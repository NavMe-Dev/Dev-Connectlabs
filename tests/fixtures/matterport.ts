import type { Page } from "@playwright/test";

export const readLookAroundCalls = (page: Page) =>
  page.evaluate(
    () =>
      (window as any).__testRelativeRotations as {
        vertical: number;
        horizontal: number;
        options: { speed: number };
        sweep: string;
        position: { x: number; y: number; z: number };
        pitch: number;
        mode: string;
      }[],
  );

export async function mockMatterport(page: Page) {
  // The SDK is mocked; provide a WebGL capability signal even when CI runs
  // headless Chromium without a GPU. Tests can opt out to simulate no WebGL.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      kind: any,
      ...args: any[]
    ) {
      if (
        (kind === "webgl" || kind === "webgl2") &&
        this.dataset.connectlabsCapability === "webgl"
      )
        return (window as any).__testWebglDisabled
          ? null
          : original.call(this, kind, ...args) || {};
      return original.call(this, kind, ...args);
    } as typeof original;
  });
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({
      body: "<html><body>Isolated third-party iframe fixture</body></html>",
      contentType: "text/html",
    }),
  );
  await page.route(/\/src\/lib\/matterport-sdk\.ts(?:\?t=\d+)?$/, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
    const tags = new Map((window.__testNativeTags || []).map(t=>[t.id,t])); window.__testTags = tags;
    const tagObservers = new Set();
    const describeTag = (id, tag) => {
      const { anchorPosition: anchor, stemVector: stem } = tag;
      const discPosition = tag.discPosition || (anchor && {
        x: anchor.x + (stem?.x || 0),
        y: anchor.y + (stem?.y || 0),
        z: anchor.z + (stem?.z || 0),
      });
      return { ...tag, id, discPosition, enabled: tag.enabled ?? true };
    };
    const tagSnapshot = () => Object.fromEntries([...tags].map(([id, tag]) => [id, describeTag(id, tag)]));
    const notifyTag = (event, id, tag) => {
      if (!tag) return;
      const collection = tagSnapshot();
      tagObservers.forEach(observer => observer[event]?.(id, describeTag(id, tag), collection));
    };
    window.__testSetTagEnabled = (id, enabled) => {
      const tag = tags.get(id);
      if (!tag) return;
      tag.enabled = enabled;
      notifyTag('onUpdated', id, tag);
    };
    let count=0; const clicks=new Set(); const poses=new Set(); const sweepListeners=new Set(); const sweepCollections=new Set();
    window.__testLifecycle=[];window.__testActions=[];window.__testClosed=[];window.__testProjection={x:200,y:220,z:0.5};
    window.__testMoves=[]; window.__testRotations=[]; window.__testModes=[]; window.__testModeMoves=[]; window.__testZoom=[]; window.__testFitCalls=[]; window.__testFloorMoves=[]; window.__testConnections=0; const modeListeners=new Set();
    let orthoZoom=5;
    const projectionFor=mode=> !window.__testAutoFitModel ? undefined : mode==="mode.floorplan"
      ? new Float32Array([0.02*5/orthoZoom,0,0,0,0,0.0333333333*5/orthoZoom,0,0,0,0,-0.02,0,0,0,0,1])
      : new Float32Array([0.974278579,0,0,0,0,1.732050808,0,0,0,0,-1.002,-1,0,0,-0.2002,0]);
    const appListeners=new Set();window.__testEmitAppPhase=phase=>appListeners.forEach(fn=>fn({phase}));
    const sweep={id:"sweep-1",sid:"sweep-1",enabled:true,position:{x:4,y:5,z:6}};
    const collection=()=>Object.fromEntries((window.__testSweeps||[sweep]).map(item=>[item.id,item]));
    let sweepsPending=Boolean(window.__testDelaySweeps);
    window.__testResolveSweeps=()=>{sweepsPending=false;sweepCollections.forEach(observer=>observer.onCollectionUpdated(collection()))};
    const pose={position:sweep.position,rotation:{x:10,y:20},projection:projectionFor("mode.inside"),sweep:sweep.id,mode:"mode.inside"};
    window.__testRelativeRotations=[];
    window.__testMaxConcurrentRotations=0;
    window.__testNativeTourStops=0;
    let activeRotations=0;
    let tourZoomLevel=1; const tourZoomListeners=new Set();
    const relativeCamera = window.__testEnableCameraRotate ? {
      zoom:{subscribe:fn=>{tourZoomListeners.add(fn);fn({level:tourZoomLevel});return {cancel:()=>tourZoomListeners.delete(fn)}}},
      rotate:async(horizontal,vertical,options) => {
        const active = ++activeRotations;
        window.__testMaxConcurrentRotations=Math.max(window.__testMaxConcurrentRotations,active);
        window.__testRelativeRotations.push({
          vertical,horizontal,options,sweep:pose.sweep,position:{...pose.position},pitch:pose.rotation.x,mode:pose.mode
        });
        try {
          if(window.__testHoldCameraRotate) await new Promise(resolve=>{window.__testResolveCameraRotate=resolve});
          const yaw=pose.rotation.y+horizontal;
          pose.rotation={x:pose.rotation.x+vertical,y:((((yaw+180)%360)+360)%360)-180};
          poses.forEach(fn=>fn(pose));
        } finally { --activeRotations; }
      },
      zoomTo:async(level) => { window.__testZoom.push({kind:"tour",level}); tourZoomLevel=level;tourZoomListeners.forEach(fn=>fn({level}));return level; },
      zoomReset:async() => { window.__testZoom.push({kind:"tour-reset"});tourZoomLevel=1;tourZoomListeners.forEach(fn=>fn({level:1})); }
    } : {};
    const playStates={ACTIVE:"tour.active",INACTIVE:"tour.inactive",STOP_SCHEDULED:"tour.stopscheduled"};
    let playState=window.__testNativeTourActive ? playStates.ACTIVE : playStates.INACTIVE;
    const tourListeners=new Set();
    const nativeTour = window.__testEnableCameraRotate ? {
      Tour:{
        PlayState:playStates,
        state:{subscribe(fn){tourListeners.add(fn);fn({current:playState});return {cancel(){tourListeners.delete(fn)}}}},
        stop:async()=>{
          window.__testNativeTourStops++;
          playState=playStates.INACTIVE;
          tourListeners.forEach(fn=>fn({current:playState}));
        }
      }
    } : {};
    const projectWorld=(point,camera,size)=>{
      if(!window.__testAutoFitModel||window.__testFixedProjection)return window.__testProjection;
      const yaw=camera.rotation.y*Math.PI/180,pitch=camera.rotation.x*Math.PI/180;
      const delta={x:point.x-camera.position.x,y:point.y-camera.position.y,z:point.z-camera.position.z};
      const right={x:Math.cos(yaw),y:0,z:-Math.sin(yaw)};
      const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
      if(camera.mode==="mode.floorplan"){
        const down={x:Math.sin(yaw),y:0,z:Math.cos(yaw)};
        return {x:size.w/2+dot(delta,right)*size.w*camera.projection[0]/2,y:size.h/2+dot(delta,down)*size.h*camera.projection[5]/2,z:0.5};
      }
      const up={x:Math.sin(yaw)*Math.sin(pitch),y:Math.cos(pitch),z:Math.cos(yaw)*Math.sin(pitch)};
      const forward={x:-Math.sin(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)};
      const depth=dot(delta,forward);
      return {x:(dot(delta,right)*camera.projection[0]/depth+1)*size.w/2,y:(1-dot(delta,up)*camera.projection[5]/depth)*size.h/2,z:depth>0?0.5:-0.5};
    };
    window.__testProjectWorld=point=>{const rect=document.querySelector('.viewer-frame').getBoundingClientRect();const p=projectWorld(point,pose,{w:rect.width,h:rect.height});return {x:p.x+rect.x,y:p.y+rect.y,z:p.z}};
    window.__testPose=pose;
    window.__testMoveToSweep=next=>{Object.assign(sweep,next);pose.position={...sweep.position};pose.sweep=sweep.id;pose.mode="mode.inside";sweepCollections.forEach(observer=>observer.onCollectionUpdated(collection()));sweepListeners.forEach(fn=>fn(sweep));poses.forEach(fn=>fn(pose));};
    window.__testCamera=p=>{Object.assign(pose,p);poses.forEach(fn=>fn(pose));};
    window.__testEmitMode=mode=>{pose.mode=mode;pose.projection=projectionFor(mode);modeListeners.forEach(fn=>fn(mode));poses.forEach(fn=>fn(pose));};
    window.__testEmitClick=id=>clicks.forEach(fn=>fn(id));
    window.__testProject=(x,y,z=0.5)=>{window.__testProjection={x,y,z};window.__testFixedProjection=true;poses.forEach(fn=>fn(pose));};
    export const sdkError = error => error.message || String(error);
    export const matterportFailure = () => "sdk-error";
    export const raycastPosition = async () => window.__testHit || ({x:1,y:2,z:3});
    export const connectMatterport = async () => {
      if(window.__testDelaySdk) await new Promise(resolve => { window.__testResolveSdk = resolve; });
      if(window.__testFailSdk) throw new Error("Fixture connection unavailable");
      window.__testConnections++;
      let disconnected=false;
      const assertConnected=()=>{if(disconnected&&window.__testStrictDisconnect)throw new Error("The sdk has been disconnected and can't make any new calls")};
      return {dispose(){disconnected=true;window.__testLifecycle.push("disconnect")},sdk:{
      ...nativeTour,
      App:{Phase:{PLAYING:"appphase.playing",ERROR:"appphase.error"},state:{subscribe:fn=>{appListeners.add(fn);fn({phase:"appphase.playing"});return {cancel(){appListeners.delete(fn)}}}}},
      Mattertag:{Event:{CLICK:'tag.click'},navigateToTag:async id=>{if(window.__testDelayEquipmentFocus)await new Promise(resolve=>{window.__testResolveEquipmentFocus=()=>{window.__testDelayEquipmentFocus=false;resolve()}});(window.__testEquipmentMoves ||= []).push(id)}},on:(event,fn)=>{clicks.add(fn)},off:(event,fn)=>{assertConnected();window.__testLifecycle.push("off");clicks.delete(fn)},
      Tag:{
        editBillboard:async(id,p)=>Object.assign(tags.get(id),p),
        editColor:async(id,color)=>Object.assign(tags.get(id),{color}),
        editPosition:async(id,p)=>{const tag=Object.assign(tags.get(id),p);notifyTag('onUpdated',id,tag)},
        data:{subscribe:observer=>{
          tagObservers.add(observer);
          observer.onCollectionUpdated?.(tagSnapshot());
          return {cancel(){tagObservers.delete(observer)}};
        }},
        allowAction:async(id,actions)=>window.__testActions.push({id,actions}),
        close:async id=>window.__testClosed.push(id),
        add:async tag=>{const id='fixture-'+(++count);tags.set(id,tag);notifyTag('onAdded',id,tag);return [id]},
        remove:async(...ids)=>ids.forEach(id=>{const tag=tags.get(id);tags.delete(id);notifyTag('onRemoved',id,tag)}),
        openTags:{subscribe:()=>({cancel(){assertConnected()}})},
      },
      Settings:{update:async(key,value)=>{(window.__testSettings ||= []).push({key,value})}},
      Renderer:{getWorldPositionData:async()=>({position:"__testMarkerOccluder" in window ? window.__testMarkerOccluder : {x:1,y:2,z:3}}),takeScreenShot:async(size,options)=>{if(window.__testPhotographicFrames){
        (window.__testPhotographicCaptures ||= []).push({size,sweep:pose.sweep});
        const canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;const context=canvas.getContext('2d');
        context.fillStyle=window.__testBlankDestination&&pose.sweep==='destination'?'#171719':'#eee5dc';context.fillRect(0,0,size.width,size.height);
        if(!(window.__testBlankDestination&&pose.sweep==='destination')){context.fillStyle='#d75c20';context.fillRect(0,0,size.width/2,size.height/2);context.fillStyle='#394751';context.fillRect(size.width/2,size.height/2,size.width/2,size.height/2)}
        return window.__testCaptureJpeg?canvas.toDataURL('image/jpeg').replace('data:image/jpeg;','data:image/jpg;'):canvas.toDataURL('image/png');
      }if(window.__testRenderHealthImage!==undefined){window.__testRenderHealthCaptures=(window.__testRenderHealthCaptures||0)+1;if(window.__testRenderHealthHold)await new Promise(resolve=>{window.__testResolveRenderHealth=()=>{window.__testRenderHealthHold=false;resolve()}});return window.__testRenderHealthImage}if(!window.__testPanoramaSnapshots)return undefined;(window.__testPanoramaCaptures ||= []).push({size,options});return "data:image/jpg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzSiiiug5z/9k="}},
      Conversion:{worldToScreen:projectWorld},Sweep:{Transition:{FLY:"fly",FADEOUT:"fadeout",INSTANT:"instant"},moveTo:async(id,options)=>{if(window.__testFailTourMoveTo===id)throw new Error("Fixture scan point navigation failed");window.__testMoves.push({id,options});if(window.__testDelayEquipmentFocus)await new Promise(resolve=>{window.__testResolveEquipmentFocus=()=>{window.__testDelayEquipmentFocus=false;resolve()}});if(window.__testDelayTourMove)await new Promise(resolve=>{window.__testResolveTourMove=()=>{window.__testDelayTourMove=false;resolve()}});const destination=(window.__testSweeps||[sweep]).find(item=>[item.id,item.sid,item.uuid].includes(id));if(destination&&window.__testDelayEquipmentPose){window.__testPendingEquipmentDestination=destination;window.__testResolveEquipmentPose=()=>{window.__testDelayEquipmentPose=false;window.__testMoveToSweep(destination);if(options?.rotation)window.__testCamera({rotation:{...options.rotation}})}}if(destination&&!window.__testDelayEquipmentPose){Object.assign(sweep,destination);pose.position={...sweep.position};pose.sweep=sweep.id;}if(options?.rotation&&!window.__testDelayEquipmentPose)pose.rotation={...options.rotation};sweepListeners.forEach(fn=>fn(sweep));pose.mode="mode.inside";pose.projection=projectionFor(pose.mode);poses.forEach(fn=>fn(pose));return id},current:{subscribe:fn=>{sweepListeners.add(fn);fn(sweep);return {cancel(){sweepListeners.delete(fn)}}}},data:{subscribe:observer=>{sweepCollections.add(observer);if(!sweepsPending)observer.onCollectionUpdated(collection());return {cancel(){sweepCollections.delete(observer)}}}}},Camera:{...relativeCamera,Direction:{FORWARD:"FORWARD",BACK:"BACK",LEFT:"LEFT",RIGHT:"RIGHT"},moveInDirection:async(direction)=>{(window.__testDirections ||= []).push(direction);},pan:async(position)=>{(window.__testPans ||= []).push(position);pose.position={...pose.position,x:position.x,z:position.z};poses.forEach(fn=>fn(pose));},setRotation:async(rotation,options)=>{window.__testRotations.push({rotation:{...rotation},options});pose.rotation={...rotation};poses.forEach(fn=>fn(pose));},TransitionType:{INSTANT:"instant",FLY:"fly"},pose:{subscribe:fn=>{poses.add(fn);fn(pose);return {cancel:()=>poses.delete(fn)}}},zoomBy:async delta=>{window.__testZoom.push({kind:"inside",delta});return 1+delta},lookAt:async(position,options)=>{window.__testZoom.push({kind:"dollhouse",position,options});window.__testFitCalls.push({kind:"dollhouse",position,options});if(window.__testDelayEquipmentPose){window.__testResolveEquipmentPose=()=>{window.__testDelayEquipmentPose=false;window.__testMoveToSweep(window.__testPendingEquipmentDestination);const d={x:position.x-pose.position.x,y:position.y-pose.position.y,z:position.z-pose.position.z};window.__testCamera({mode:"mode.inside",rotation:{x:Math.atan2(d.y,Math.hypot(d.x,d.z))*180/Math.PI,y:Math.atan2(-d.x,-d.z)*180/Math.PI}})}}if(window.__testConfirmEquipmentFocus&&!window.__testDelayEquipmentPose){const d={x:position.x-pose.position.x,y:position.y-pose.position.y,z:position.z-pose.position.z};window.__testCamera({mode:"mode.inside",rotation:{x:Math.atan2(d.y,Math.hypot(d.x,d.z))*180/Math.PI,y:Math.atan2(-d.x,-d.z)*180/Math.PI}})}if(window.__testAutoFitModel&&options?.offset){pose.position={x:position.x+options.offset.x,y:position.y+options.offset.y,z:position.z+options.offset.z};poses.forEach(fn=>fn(pose))}}}, Room:{data:{subscribe:observer=>{if(window.__testAutoFitModel)observer.onCollectionUpdated({"room-one":{id:"room-one",label:"Fixture room",bounds:{min:{x:-30,y:-2,z:-10},max:{x:30,y:4,z:10}},floorInfo:{id:"floor-1",sequence:0},size:{x:60,y:6,z:20},center:{x:0,y:1,z:0}},"other-floor":{id:"other-floor",label:"Other floor",bounds:{min:{x:-300,y:20,z:-100},max:{x:300,y:30,z:100}},floorInfo:{id:"floor-2",sequence:1},size:{x:600,y:10,z:200},center:{x:0,y:25,z:0}}});return {cancel(){}}}}}, Floor:{current:{subscribe:fn=>{if(window.__testAutoFitModel)fn({id:"floor-1",sequence:0,name:"ConnectLabs"});return {cancel(){}}}},data:{subscribe:observer=>{if(window.__testAutoFitModel)observer.onCollectionUpdated?.({"floor-1":{id:"floor-1",sequence:0,name:"ConnectLabs"}});return {cancel(){}}}},moveTo:async floor=>window.__testFloorMoves.push(floor)},Mode:{Mode:{DOLLHOUSE:"mode.dollhouse",INSIDE:"mode.inside",FLOORPLAN:"mode.floorplan"},current:{subscribe:fn=>{modeListeners.add(fn);fn(pose.mode);return {cancel:()=>modeListeners.delete(fn)}}},moveTo:async(mode,options)=>{if(window.__testFailModeMove){window.__testFailModeMove=false;throw new Error("Mode.moveTo -> Could not move to 3")}window.__testModes.push(mode);window.__testModeMoves.push({mode,options});if(options?.position)window.__testFitCalls.push({kind:"floorplan",mode,options});pose.mode=mode;if(options?.zoom)orthoZoom=options.zoom;pose.projection=projectionFor(mode);if(options?.position)pose.position={...options.position};if(options?.rotation)pose.rotation={...options.rotation};modeListeners.forEach(fn=>fn(mode));poses.forEach(fn=>fn(pose));return mode}}
    }};
    };
  `,
    }),
  );
}

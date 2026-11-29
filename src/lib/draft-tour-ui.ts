import type { TourLanguage } from "./narrated-tour";

type Copy = {
  draft: string;
  quick: string;
  complete: string;
  discover: string;
  intro: string;
  mode: string;
  language: string;
  voice: string;
  subtitles: string;
  motion: string;
  volume: string;
  pause: string;
  resume: string;
  start: string;
  silentStart: string;
  replay: string;
  replayStop: string;
  retry: string;
  playVoice: string;
  explore: string;
  exploreSpaces: string;
  contact: string;
  continueSilent: string;
  previous: string;
  next: string;
  exit: string;
  collapse: string;
  expand: string;
  mapped: string;
  missing: string;
  duration: string;
  missingHeading: string;
  unavailable: string;
  connecting: string;
  preparing: string;
  stop: string;
  stopProgress: string;
  stops: string;
  locationPending: string;
  locationPendingDetails: string;
  contentPending: string;
};

const copy: Record<TourLanguage, Copy> = {
  "en-US": {
    draft: "Draft guided tour preview",
    quick: "Quick Tour",
    complete: "Complete Guided Tour",
    discover: "Discover ConnectLabs",
    intro:
      "Explore our laboratories, workspaces, amenities, and innovation ecosystem with your personal virtual guide.",
    mode: "Tour mode",
    language: "Tour language",
    voice: "Voice narration",
    subtitles: "Subtitles",
    motion: "Reduced motion",
    volume: "Volume",
    pause: "Pause",
    resume: "Resume Guided Tour",
    start: "Start Guided Tour",
    silentStart: "Start without Voice",
    replay: "Replay Tour",
    replayStop: "Replay current stop",
    retry: "Retry Stop",
    playVoice: "Play Voice",
    explore: "Explore on My Own",
    exploreSpaces: "Explore Spaces",
    contact: "Contact Our Team",
    continueSilent: "Continue Without Voice",
    previous: "Previous stop",
    next: "Next stop",
    exit: "Exit guided tour",
    collapse: "Collapse tour controls",
    expand: "Expand tour controls",
    mapped: "mapped stops",
    missing: "need a viewpoint",
    duration: "Duration varies with the voice available on this device.",
    missingHeading: "Stops awaiting a verified viewpoint",
    unavailable: "Browser voice narration is unavailable on this device.",
    connecting: "Connecting to the 3D viewer…",
    preparing: "Preparing narration…",
    stop: "Stop Tour",
    stopProgress: "Stop {current} of {total}",
    stops: "tour stops",
    locationPending: "Location confirmation pending",
    locationPendingDetails:
      "This stop stays in the tour sequence. Its panorama and camera direction need confirmation, so the view has not moved. Select Next to review the following stop.",
    contentPending: "Narration and subtitles are pending in this language.",
  },
  "es-US": {
    draft: "Vista previa de voz · borrador",
    quick: "Visita breve",
    complete: "Visita guiada completa",
    discover: "Descubra ConnectLabs",
    intro:
      "Explore nuestros laboratorios, espacios de trabajo, servicios y ecosistema de innovación con su guía virtual.",
    mode: "Tipo de visita",
    language: "Idioma de la visita",
    voice: "Narración",
    subtitles: "Subtítulos",
    motion: "Reducir movimiento",
    volume: "Volumen",
    pause: "Pausar",
    resume: "Reanudar la visita",
    start: "Iniciar visita guiada",
    silentStart: "Iniciar sin voz",
    replay: "Repetir visita",
    replayStop: "Repetir esta parada",
    retry: "Reintentar parada",
    playVoice: "Reproducir voz",
    explore: "Explorar por mi cuenta",
    exploreSpaces: "Explorar espacios",
    contact: "Contactar al equipo",
    continueSilent: "Continuar sin voz",
    previous: "Parada anterior",
    next: "Siguiente parada",
    exit: "Salir de la visita",
    collapse: "Ocultar controles",
    expand: "Mostrar controles",
    mapped: "paradas ubicadas",
    missing: "necesitan una vista",
    duration: "La duración depende de la voz disponible en este dispositivo.",
    missingHeading: "Paradas pendientes de una vista verificada",
    unavailable: "La narración de voz no está disponible en este dispositivo.",
    connecting: "Conectando con el visor 3D…",
    preparing: "Preparando la narración…",
    stop: "Detener visita",
    stopProgress: "Parada {current} de {total}",
    stops: "paradas de la visita",
    locationPending: "Ubicación pendiente de confirmación",
    locationPendingDetails:
      "Esta parada conserva su lugar en la visita. El panorama y la orientación deben confirmarse; la vista no se ha movido. Seleccione Siguiente para revisar la próxima parada.",
    contentPending:
      "La narración y los subtítulos están pendientes en este idioma.",
  },
  "fr-FR": {
    draft: "Aperçu vocal · brouillon",
    quick: "Visite rapide",
    complete: "Visite guidée complète",
    discover: "Découvrez ConnectLabs",
    intro:
      "Explorez nos laboratoires, espaces de travail, équipements et notre écosystème d'innovation avec votre guide virtuel.",
    mode: "Type de visite",
    language: "Langue de la visite",
    voice: "Narration vocale",
    subtitles: "Sous-titres",
    motion: "Réduire les mouvements",
    volume: "Volume",
    pause: "Pause",
    resume: "Reprendre la visite",
    start: "Commencer la visite",
    silentStart: "Commencer sans voix",
    replay: "Revoir la visite",
    replayStop: "Rejouer cette étape",
    retry: "Réessayer l'étape",
    playVoice: "Lancer la voix",
    explore: "Explorer librement",
    exploreSpaces: "Explorer les espaces",
    contact: "Contacter l'équipe",
    continueSilent: "Continuer sans voix",
    previous: "Étape précédente",
    next: "Étape suivante",
    exit: "Quitter la visite",
    collapse: "Masquer les commandes",
    expand: "Afficher les commandes",
    mapped: "étapes localisées",
    missing: "ont besoin d'un point de vue",
    duration: "La durée dépend de la voix disponible sur cet appareil.",
    missingHeading: "Étapes en attente d'un point de vue vérifié",
    unavailable: "La narration vocale est indisponible sur cet appareil.",
    connecting: "Connexion à la visite 3D…",
    preparing: "Préparation de la narration…",
    stop: "Arrêter la visite",
    stopProgress: "Étape {current} sur {total}",
    stops: "étapes de la visite",
    locationPending: "Lieu en attente de confirmation",
    locationPendingDetails:
      "Cette étape conserve sa place dans la visite. Le panorama et l’orientation doivent être confirmés ; la vue n’a pas bougé. Sélectionnez Suivant pour examiner l’étape suivante.",
    contentPending:
      "La narration et les sous-titres sont en attente dans cette langue.",
  },
  ar: {
    draft: "معاينة صوتية أولية",
    quick: "جولة سريعة",
    complete: "جولة إرشادية كاملة",
    discover: "اكتشف كونكت لابز",
    intro:
      "استكشف مختبراتنا ومساحات العمل والمرافق ومنظومة الابتكار مع دليلك الافتراضي.",
    mode: "نوع الجولة",
    language: "لغة الجولة",
    voice: "السرد الصوتي",
    subtitles: "الترجمة النصية",
    motion: "تقليل الحركة",
    volume: "مستوى الصوت",
    pause: "إيقاف مؤقت",
    resume: "متابعة الجولة",
    start: "ابدأ الجولة",
    silentStart: "ابدأ دون صوت",
    replay: "إعادة الجولة",
    replayStop: "إعادة المحطة الحالية",
    retry: "إعادة المحطة",
    playVoice: "تشغيل الصوت",
    explore: "استكشف بنفسي",
    exploreSpaces: "استكشف المساحات",
    contact: "تواصل مع فريقنا",
    continueSilent: "متابعة دون صوت",
    previous: "المحطة السابقة",
    next: "المحطة التالية",
    exit: "الخروج من الجولة",
    collapse: "إخفاء أدوات الجولة",
    expand: "إظهار أدوات الجولة",
    mapped: "محطات محددة",
    missing: "تحتاج إلى منظور",
    duration: "تختلف المدة حسب الصوت المتاح على هذا الجهاز.",
    missingHeading: "محطات تنتظر منظوراً مؤكداً",
    unavailable: "السرد الصوتي غير متاح على هذا الجهاز.",
    connecting: "جارٍ الاتصال بالعرض ثلاثي الأبعاد…",
    preparing: "جارٍ إعداد السرد الصوتي…",
    stop: "إيقاف الجولة",
    stopProgress: "المحطة {current} من {total}",
    stops: "محطات الجولة",
    locationPending: "الموقع بانتظار التأكيد",
    locationPendingDetails:
      "تحتفظ هذه المحطة بترتيبها في الجولة. يجب تأكيد المشهد واتجاه الكاميرا، لذلك لم يتغير العرض. اختر التالي لمراجعة المحطة التالية.",
    contentPending: "السرد والترجمة النصية قيد الإعداد بهذه اللغة.",
  },
  "zh-CN": {
    draft: "语音草稿预览",
    quick: "快速导览",
    complete: "完整导览",
    discover: "探索 ConnectLabs",
    intro: "跟随虚拟向导探索我们的实验室、工作空间、设施和创新生态。",
    mode: "导览模式",
    language: "导览语言",
    voice: "语音讲解",
    subtitles: "字幕",
    motion: "减少动态效果",
    volume: "音量",
    pause: "暂停",
    resume: "继续导览",
    start: "开始导览",
    silentStart: "无语音开始",
    replay: "重播导览",
    replayStop: "重播当前站点",
    retry: "重试此站",
    playVoice: "播放语音",
    explore: "自行探索",
    exploreSpaces: "探索空间",
    contact: "联系我们",
    continueSilent: "无语音继续",
    previous: "上一站",
    next: "下一站",
    exit: "退出导览",
    collapse: "收起导览控制",
    expand: "展开导览控制",
    mapped: "个已定位站点",
    missing: "个站点需要视点",
    duration: "时长取决于此设备可用的语音。",
    missingHeading: "等待确认视点的站点",
    unavailable: "此设备不支持浏览器语音讲解。",
    connecting: "正在连接三维导览…",
    preparing: "正在准备旁白…",
    stop: "停止导览",
    stopProgress: "第 {current} 站，共 {total} 站",
    stops: "个导览站点",
    locationPending: "位置待确认",
    locationPendingDetails:
      "此站保留在导览顺序中。全景和相机方向需要确认，因此视图尚未移动。选择下一站可查看后续站点。",
    contentPending: "此语言的旁白和字幕尚待提供。",
  },
  "ja-JP": {
    draft: "音声の下書きプレビュー",
    quick: "短いツアー",
    complete: "完全ガイドツアー",
    discover: "ConnectLabs を探索",
    intro:
      "バーチャルガイドとともに、研究室、ワークスペース、設備、イノベーションの場を巡ります。",
    mode: "ツアーの種類",
    language: "ツアーの言語",
    voice: "音声案内",
    subtitles: "字幕",
    motion: "動きを抑える",
    volume: "音量",
    pause: "一時停止",
    resume: "ツアーを再開",
    start: "ツアーを開始",
    silentStart: "音声なしで開始",
    replay: "ツアーを再生",
    replayStop: "現在の見学地点を再生",
    retry: "この地点を再試行",
    playVoice: "音声を再生",
    explore: "自由に探索",
    exploreSpaces: "スペースを探索",
    contact: "チームに連絡",
    continueSilent: "音声なしで続ける",
    previous: "前の地点",
    next: "次の地点",
    exit: "ツアーを終了",
    collapse: "操作を閉じる",
    expand: "操作を開く",
    mapped: "地点を設定済み",
    missing: "地点で視点が必要",
    duration: "所要時間はこの端末の音声によって変わります。",
    missingHeading: "確認済みの視点が必要な地点",
    unavailable: "この端末ではブラウザーの音声案内を利用できません。",
    connecting: "3D ビューアーに接続中…",
    preparing: "ナレーションを準備中…",
    stop: "ツアーを停止",
    stopProgress: "全 {total} 地点中 {current} 地点目",
    stops: "見学地点",
    locationPending: "場所の確認待ち",
    locationPendingDetails:
      "この地点の順番は維持されます。パノラマとカメラの向きの確認が必要なため、画面は移動していません。「次の地点」で次の内容を確認できます。",
    contentPending: "この言語のナレーションと字幕は準備中です。",
  },
  "pt-BR": {
    draft: "Prévia de voz · rascunho",
    quick: "Tour rápido",
    complete: "Tour guiado completo",
    discover: "Conheça o ConnectLabs",
    intro:
      "Explore nossos laboratórios, espaços de trabalho, comodidades e ecossistema de inovação com seu guia virtual.",
    mode: "Tipo de tour",
    language: "Idioma do tour",
    voice: "Narração",
    subtitles: "Legendas",
    motion: "Reduzir movimento",
    volume: "Volume",
    pause: "Pausar",
    resume: "Retomar o tour",
    start: "Iniciar tour guiado",
    silentStart: "Iniciar sem voz",
    replay: "Repetir tour",
    replayStop: "Repetir esta parada",
    retry: "Tentar parada novamente",
    playVoice: "Reproduzir voz",
    explore: "Explorar por conta própria",
    exploreSpaces: "Explorar espaços",
    contact: "Falar com a equipe",
    continueSilent: "Continuar sem voz",
    previous: "Parada anterior",
    next: "Próxima parada",
    exit: "Sair do tour",
    collapse: "Ocultar controles",
    expand: "Mostrar controles",
    mapped: "paradas mapeadas",
    missing: "precisam de um ponto de vista",
    duration: "A duração varia conforme a voz disponível neste dispositivo.",
    missingHeading: "Paradas aguardando um ponto de vista verificado",
    unavailable:
      "A narração do navegador não está disponível neste dispositivo.",
    connecting: "Conectando ao visualizador 3D…",
    preparing: "Preparando a narração…",
    stop: "Parar tour",
    stopProgress: "Parada {current} de {total}",
    stops: "paradas do tour",
    locationPending: "Local aguardando confirmação",
    locationPendingDetails:
      "Esta parada mantém sua posição no tour. O panorama e a direção da câmera precisam de confirmação, por isso a vista não se moveu. Selecione Próxima para revisar a parada seguinte.",
    contentPending: "A narração e as legendas estão pendentes neste idioma.",
  },
};

export function draftTourCopy(language: TourLanguage) {
  return copy[language];
}

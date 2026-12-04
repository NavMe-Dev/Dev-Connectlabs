import type { Data } from "./data";
import { roomViewpoint } from "./room-navigation";
import type {
  NarratedTour,
  NarratedTourMode,
  TourLanguage,
} from "./narrated-tour";
import type { Row } from "./types";
import type { GuidedTourDraft } from "./guided-tour-draft";
import {
  compileCameraSequence,
  isCapturedSequenceViewpoint,
  isDraftCameraSequence,
} from "./guided-camera-sequence";
import {
  approvedEquipmentViewError,
  resolveTourLocation,
  tourLocationMetadataError,
} from "./guided-tour-locations";

type DraftStop = {
  id: string;
  roomCode?: string;
  title: string;
  scripts: Record<TourLanguage, string>;
};

const translatedTitles: Record<
  string,
  Partial<Record<TourLanguage, string>>
> = {
  "welcome-cafe": {
    "es-US": "Bienvenidos a Connect Labs",
    "fr-FR": "Bienvenue à Connect Labs",
    ar: "مرحباً بكم في كونكت لابز",
    "zh-CN": "欢迎来到 Connect Labs",
    "ja-JP": "Connect Labs へようこそ",
    "pt-BR": "Boas-vindas ao Connect Labs",
  },
  "connect-labs-cafe": {
    "es-US": "Café Connect Labs",
    "fr-FR": "Café Connect Labs",
    ar: "مقهى كونكت لابز",
    "zh-CN": "Connect Labs 咖啡区",
    "ja-JP": "Connect Labs カフェ",
    "pt-BR": "Café Connect Labs",
  },
  mural: {
    "es-US": "Mural de la innovación",
    "fr-FR": "Fresque de l’innovation",
    ar: "جدارية الابتكار",
    "zh-CN": "创新壁画",
    "ja-JP": "イノベーションの壁画",
    "pt-BR": "Mural da inovação",
  },
  creativity: {
    "es-US": "Arte y creatividad",
    "fr-FR": "Art et créativité",
    ar: "الفن والإبداع",
    "zh-CN": "艺术与创意",
    "ja-JP": "アートと創造性",
    "pt-BR": "Arte e criatividade",
  },
  "cafe-amenities": {
    "es-US": "Alimentos y servicios compartidos",
    "fr-FR": "Restauration et équipements partagés",
    ar: "الطعام والمرافق المشتركة",
    "zh-CN": "餐饮与共享设施",
    "ja-JP": "飲食と共有設備",
    "pt-BR": "Alimentação e comodidades compartilhadas",
  },
  "private-offices": {
    "es-US": "Oficinas privadas",
    "fr-FR": "Bureaux privés",
    ar: "المكاتب الخاصة",
    "zh-CN": "独立办公室",
    "ja-JP": "個室オフィス",
    "pt-BR": "Escritórios privativos",
  },
  "wet-laboratories": {
    "es-US": "Laboratorios experimentales",
    "fr-FR": "Laboratoires expérimentaux",
    ar: "المختبرات الرطبة",
    "zh-CN": "湿实验室",
    "ja-JP": "ウェットラボ",
    "pt-BR": "Laboratórios experimentais",
  },
  "shared-workspaces": {
    "es-US": "Escritorios dedicados y espacios compartidos",
    "fr-FR": "Bureaux dédiés et espaces partagés",
    ar: "المكاتب المخصصة ومساحات العمل المشتركة",
    "zh-CN": "专属工位与共享工作空间",
    "ja-JP": "専用デスクと共有ワークスペース",
    "pt-BR": "Mesas dedicadas e espaços compartilhados",
  },
  "phone-wellness": {
    "es-US": "Cabinas telefónicas y sala de bienestar",
    "fr-FR": "Cabines téléphoniques et salle de bien-être",
    ar: "غرف المكالمات وغرفة العافية",
    "zh-CN": "电话间与健康休息室",
    "ja-JP": "電話ブースとウェルネスルーム",
    "pt-BR": "Cabines telefônicas e sala de bem-estar",
  },
  "business-support": {
    "es-US": "Socios de desarrollo económico",
    "fr-FR": "Partenaires du développement économique",
    ar: "شركاء التنمية الاقتصادية",
    "zh-CN": "经济发展合作伙伴",
    "ja-JP": "経済開発のパートナー",
    "pt-BR": "Parceiros de desenvolvimento econômico",
  },
  partnerships: {
    "es-US": "Inversores y asesores",
    "fr-FR": "Investisseurs et conseillers",
    ar: "المستثمرون والمستشارون",
    "zh-CN": "投资者与顾问",
    "ja-JP": "投資家とアドバイザー",
    "pt-BR": "Investidores e mentores",
  },
  ecosystem: {
    "es-US": "Ecosistema empresarial",
    "fr-FR": "Écosystème d’entreprises",
    ar: "منظومة الشركات",
    "zh-CN": "企业生态",
    "ja-JP": "企業エコシステム",
    "pt-BR": "Ecossistema de empresas",
  },
  "medical-devices": {
    "es-US": "Innovación en dispositivos médicos – IRCAD",
    "fr-FR": "Innovation en dispositifs médicaux – IRCAD",
    ar: "ابتكار الأجهزة الطبية – IRCAD",
    "zh-CN": "医疗器械创新 — IRCAD",
    "ja-JP": "医療機器イノベーション — IRCAD",
    "pt-BR": "Inovação em dispositivos médicos – IRCAD",
  },
  "shared-equipment": {
    "es-US": "Equipos compartidos y alquiler por banco de laboratorio",
    "fr-FR": "Équipements partagés et location de paillasse",
    ar: "المعدات المشتركة وتأجير مناضد المختبر",
    "zh-CN": "共享设备与实验台租赁",
    "ja-JP": "共有機器とベンチ単位の利用",
    "pt-BR": "Equipamentos compartilhados e aluguel de bancadas",
  },
  "meeting-spaces": {
    "es-US": "Salas de reunión y conferencias",
    "fr-FR": "Salles de réunion et de conférence",
    ar: "غرف الاجتماعات والمؤتمرات",
    "zh-CN": "小组会议室与会议空间",
    "ja-JP": "ハドルルームと会議室",
    "pt-BR": "Salas de reunião e conferência",
  },
  closing: {
    "es-US": "Cierre – La experiencia Connect Labs",
    "fr-FR": "Conclusion – L’expérience Connect Labs",
    ar: "الختام – تجربة كونكت لابز",
    "zh-CN": "结束 — Connect Labs 体验",
    "ja-JP": "結び — Connect Labs の体験",
    "pt-BR": "Encerramento – A experiência Connect Labs",
  },
};

// Client-review copy based on the supplied 16-stop brief. The source video and
// approved transcript have not been supplied; every script and translation is
// draft content pending review. Room codes are legacy hints, not verification.
export const DRAFT_TOUR_STOPS: DraftStop[] = [
  {
    id: "welcome-cafe",
    roomCode: "C-3",
    title: "Welcome to Connect Labs",
    scripts: {
      "en-US":
        "Welcome to Connect Labs at The Pearl. Here, researchers, entrepreneurs, and growing companies share an innovation ecosystem that connects people, ideas, and places to work. Join us as we explore the spaces and community that support their next steps.",
      "es-US":
        "Bienvenidos a Connect Labs en The Pearl. Aquí, investigadores, emprendedores y empresas en crecimiento comparten un ecosistema de innovación que conecta personas, ideas y espacios de trabajo. Acompáñenos a conocer los espacios y la comunidad que apoyan sus próximos pasos.",
      "fr-FR":
        "Bienvenue à Connect Labs, à The Pearl. Chercheurs, entrepreneurs et entreprises en croissance partagent ici un écosystème d’innovation qui relie les personnes, les idées et les espaces de travail. Découvrez avec nous les lieux et la communauté qui accompagnent leurs prochaines étapes.",
      ar: "مرحباً بكم في كونكت لابز في ذا بيرل. يجمع هذا المكان الباحثين ورواد الأعمال والشركات المتنامية ضمن منظومة ابتكار تربط الأشخاص والأفكار ومساحات العمل. انضموا إلينا لاستكشاف المساحات والمجتمع اللذين يدعمان خطواتهم المقبلة.",
      "zh-CN":
        "欢迎来到 The Pearl 的 Connect Labs。在这里，研究人员、创业者和成长中的企业共享一个连接人才、创意与工作空间的创新生态。请跟随我们，了解支持他们迈向下一阶段的空间与社区。",
      "ja-JP":
        "The Pearl の Connect Labs へようこそ。研究者、起業家、成長中の企業が、人とアイデアと仕事の場をつなぐイノベーションの環境を共有しています。次の一歩を支える空間とコミュニティをご案内します。",
      "pt-BR":
        "Boas-vindas ao Connect Labs no The Pearl. Aqui, pesquisadores, empreendedores e empresas em crescimento compartilham um ecossistema de inovação que conecta pessoas, ideias e espaços de trabalho. Venha conhecer os ambientes e a comunidade que apoiam seus próximos passos.",
    },
  },
  {
    id: "connect-labs-cafe",
    title: "Connect Labs Cafe",
    scripts: {
      "en-US":
        "The Connect Labs Cafe is a welcoming place to meet, pause, and connect. Conversations here bring members together beyond their offices and laboratories, creating space to exchange ideas and build relationships across the community.",
      "es-US":
        "El Café Connect Labs es un lugar acogedor para reunirse, hacer una pausa y conectar. Las conversaciones reúnen a los miembros fuera de sus oficinas y laboratorios, y abren espacio para intercambiar ideas y construir relaciones en la comunidad.",
      "fr-FR":
        "Le café Connect Labs est un lieu accueillant pour se retrouver, faire une pause et échanger. Les conversations y réunissent les membres au-delà des bureaux et des laboratoires, et leur permettent de partager des idées et de tisser des liens.",
      ar: "مقهى كونكت لابز مكان مريح للقاء والاستراحة والتواصل. تجمع الأحاديث هنا الأعضاء خارج مكاتبهم ومختبراتهم، وتتيح لهم تبادل الأفكار وبناء علاقات داخل المجتمع.",
      "zh-CN":
        "Connect Labs 咖啡区是一个温馨的见面、休息与交流场所。在办公室和实验室之外，成员们可以在这里交谈、分享想法，并与社区中的其他人建立联系。",
      "ja-JP":
        "Connect Labs カフェは、人と会い、一息つき、交流できる居心地のよい場所です。オフィスや研究室を離れた会話がメンバーを結び、アイデアを交換し、コミュニティの中で関係を育むきっかけになります。",
      "pt-BR":
        "O Café Connect Labs é um lugar acolhedor para se encontrar, fazer uma pausa e criar conexões. As conversas reúnem os membros fora dos escritórios e laboratórios, abrindo espaço para trocar ideias e construir relações na comunidade.",
    },
  },
  {
    id: "mural",
    title: "Innovation Mural",
    scripts: {
      "en-US":
        "This mural was created with artist Natalie and a neurosurgeon. It follows the journey of an idea as it develops into something meaningful, bringing an artistic perspective to the inspiration and collaboration at the heart of innovation.",
      "es-US":
        "Este mural se creó con la artista Natalie y un neurocirujano. Sigue el recorrido de una idea hasta convertirse en algo significativo y aporta una mirada artística a la inspiración y la colaboración que impulsan la innovación.",
      "fr-FR":
        "Cette fresque a été créée avec l’artiste Natalie et un neurochirurgien. Elle suit le parcours d’une idée qui devient quelque chose de porteur de sens, et donne une perspective artistique à l’inspiration et à la collaboration au cœur de l’innovation.",
      ar: "أُنجزت هذه الجدارية بالتعاون مع الفنانة ناتالي وجراح أعصاب. وهي تتتبع رحلة الفكرة حتى تتطور إلى شيء ذي معنى، وتقدم رؤية فنية للإلهام والتعاون في صميم الابتكار.",
      "zh-CN":
        "这幅壁画由艺术家 Natalie 与一位神经外科医生共同参与创作。它描绘了一个想法逐步发展为有意义成果的过程，以艺术视角呈现创新中重要的灵感与协作。",
      "ja-JP":
        "この壁画は、アーティストの Natalie と脳神経外科医との協力で制作されました。一つのアイデアが意味のあるものへ育つ過程を描き、イノベーションの中心にあるひらめきと協力を芸術の視点から伝えています。",
      "pt-BR":
        "Este mural foi criado com a artista Natalie e um neurocirurgião. Ele acompanha a jornada de uma ideia até se transformar em algo significativo, trazendo uma perspectiva artística à inspiração e à colaboração que estão no centro da inovação.",
    },
  },
  {
    id: "creativity",
    title: "Art & Creativity",
    scripts: {
      "en-US":
        "Local artwork and quarterly art shows bring creative expression into the Connect Labs environment. They invite members to pause, see a different perspective, and consider how creativity can inspire new approaches in science, business, and innovation.",
      "es-US":
        "Las obras de artistas locales y las exposiciones trimestrales aportan expresión creativa al entorno de Connect Labs. Invitan a detenerse, descubrir otra perspectiva y pensar en cómo la creatividad puede inspirar nuevos enfoques en la ciencia, los negocios y la innovación.",
      "fr-FR":
        "Les œuvres d’artistes locaux et les expositions trimestrielles font entrer la création dans l’environnement de Connect Labs. Elles invitent à faire une pause, à changer de regard et à réfléchir à de nouvelles approches en science, en entreprise et en innovation.",
      ar: "تضيف الأعمال الفنية المحلية والمعارض الفصلية تعبيراً إبداعياً إلى بيئة كونكت لابز. وهي تدعو الأعضاء إلى التوقف ورؤية الأمور من زاوية مختلفة، والتفكير في دور الإبداع في إلهام مناهج جديدة للعلوم والأعمال والابتكار.",
      "zh-CN":
        "本地艺术作品与每季度举办的艺术展为 Connect Labs 带来创意表达。它们邀请成员稍作停留、换一个视角，思考创造力如何为科学、商业与创新带来新的方法。",
      "ja-JP":
        "地元のアート作品と四半期ごとの展示が、Connect Labs に創造的な表現をもたらします。立ち止まり、別の視点に触れながら、科学やビジネス、イノベーションに新しい発想を生む創造性について考えるきっかけになります。",
      "pt-BR":
        "Obras de artistas locais e exposições trimestrais trazem expressão criativa ao Connect Labs. Elas convidam os membros a fazer uma pausa, conhecer outra perspectiva e pensar em como a criatividade pode inspirar novas abordagens na ciência, nos negócios e na inovação.",
    },
  },
  {
    id: "cafe-amenities",
    roomCode: "C-3",
    title: "Food & Shared Amenities",
    scripts: {
      "en-US":
        "Shared kitchen facilities help make the working day more comfortable. Fresh fruit, smoothie Tuesdays, refrigerators, and coffee are part of the member experience. These everyday amenities also create opportunities to meet and continue a conversation away from the desk.",
      "es-US":
        "Las instalaciones de cocina compartida hacen más cómoda la jornada laboral. La fruta fresca, los martes de batidos, los refrigeradores y el café forman parte de la experiencia de los miembros. Estos servicios cotidianos también facilitan encuentros y conversaciones fuera del escritorio.",
      "fr-FR":
        "La cuisine partagée contribue au confort de la journée de travail. Des fruits frais, les mardis smoothies, des réfrigérateurs et du café font partie des services destinés aux membres. Ces moments du quotidien permettent aussi de se rencontrer et d’échanger loin du bureau.",
      ar: "تجعل مرافق المطبخ المشتركة يوم العمل أكثر راحة. وتشمل تجربة الأعضاء الفواكه الطازجة وسموذي يوم الثلاثاء والثلاجات والقهوة. وتتيح هذه المرافق اليومية أيضاً فرصاً للقاء ومواصلة الحديث بعيداً عن المكتب.",
      "zh-CN":
        "共享厨房设施让工作日更加舒适。新鲜水果、周二果昔活动、冰箱和咖啡都是成员体验的一部分。这些日常设施也让大家有机会离开工位，与他人见面并继续交流。",
      "ja-JP":
        "共有キッチンの設備が、日々の仕事をより快適にします。新鮮な果物、火曜日のスムージー、冷蔵庫、コーヒーもメンバーの毎日を彩ります。こうした日常の場でも、デスクを離れて人と会い、会話を続けられます。",
      "pt-BR":
        "As instalações de cozinha compartilhada tornam o dia de trabalho mais confortável. Frutas frescas, terças de smoothie, geladeiras e café fazem parte da experiência dos membros. Essas comodidades também criam oportunidades de encontro e conversa longe da mesa de trabalho.",
    },
  },
  {
    id: "private-offices",
    title: "Private Offices",
    scripts: {
      "en-US":
        "Private offices offer a dedicated setting for digital health companies and other growing businesses. They give teams a place for focused work, meetings, and collaboration while remaining part of the wider Connect Labs community.",
      "es-US":
        "Las oficinas privadas ofrecen un entorno dedicado a empresas de salud digital y otros negocios en crecimiento. Dan a los equipos un lugar para concentrarse, reunirse y colaborar sin dejar de formar parte de la comunidad de Connect Labs.",
      "fr-FR":
        "Les bureaux privés offrent un cadre dédié aux entreprises de santé numérique et aux autres structures en croissance. Les équipes peuvent s’y concentrer, se réunir et collaborer tout en restant membres de la communauté Connect Labs.",
      ar: "توفر المكاتب الخاصة بيئة مخصصة لشركات الصحة الرقمية وغيرها من الأعمال المتنامية. وتمنح الفرق مكاناً للعمل بتركيز والاجتماعات والتعاون، مع البقاء جزءاً من مجتمع كونكت لابز الأوسع.",
      "zh-CN":
        "独立办公室为数字健康企业和其他成长中的公司提供专属空间。团队可以在这里专注工作、开会和协作，同时保持与 Connect Labs 社区的联系。",
      "ja-JP":
        "個室オフィスは、デジタルヘルス企業や成長中の企業に専用の仕事場を提供します。チームは集中した作業や会議、協力を進めながら、Connect Labs のコミュニティにも参加できます。",
      "pt-BR":
        "Os escritórios privativos oferecem um ambiente dedicado a empresas de saúde digital e outros negócios em crescimento. As equipes têm um lugar para trabalhar com foco, reunir-se e colaborar, mantendo a conexão com a comunidade do Connect Labs.",
    },
  },
  {
    id: "wet-laboratories",
    roomCode: "L-3",
    title: "Wet Laboratories",
    scripts: {
      "en-US":
        "The laboratory spaces introduced in this tour include small, medium, and large labs, along with facilities with fume hoods. This range gives research teams different workspace options to discuss as their work develops. The Connect Labs team can confirm the facilities and availability suited to each project.",
      "es-US":
        "Los espacios de laboratorio presentados incluyen laboratorios pequeños, medianos y grandes, además de instalaciones con campanas extractoras. Esta variedad ofrece opciones para los equipos a medida que avanza su investigación. El equipo de Connect Labs puede confirmar las instalaciones y la disponibilidad adecuadas para cada proyecto.",
      "fr-FR":
        "Les espaces présentés comprennent des laboratoires petits, moyens et grands, ainsi que des installations équipées de sorbonnes. Les équipes de recherche disposent ainsi de différentes options à étudier selon l’évolution de leurs travaux. L’équipe Connect Labs peut confirmer les équipements et les disponibilités adaptés à chaque projet.",
      ar: "تشمل المساحات المخبرية المعروضة مختبرات صغيرة ومتوسطة وكبيرة، إلى جانب مرافق مزودة بخزانات شفط الأبخرة. ويتيح هذا التنوع خيارات تناقشها فرق البحث مع تطور أعمالها. ويمكن لفريق كونكت لابز تأكيد المرافق والتوافر المناسبين لكل مشروع.",
      "zh-CN":
        "本次导览介绍的实验空间包括小型、中型和大型实验室，以及配有通风橱的设施。随着研究推进，团队可以讨论不同的空间方案。Connect Labs 团队可进一步确认适合各项目的设施及可用情况。",
      "ja-JP":
        "このツアーでは、小・中・大規模のラボと、ドラフトチャンバーを備えた施設を紹介します。研究の進展に合わせて、チームはさまざまな仕事場の選択肢を検討できます。各プロジェクトに適した設備と利用状況は、Connect Labs の担当者にご確認ください。",
      "pt-BR":
        "Os espaços apresentados incluem laboratórios pequenos, médios e grandes, além de instalações com capelas de exaustão. Essa variedade oferece opções para as equipes conforme a pesquisa avança. A equipe do Connect Labs pode confirmar as instalações e a disponibilidade adequadas a cada projeto.",
    },
  },
  {
    id: "shared-workspaces",
    roomCode: "R717",
    title: "Dedicated Desks & Shared Workspaces",
    scripts: {
      "en-US":
        "Innovation can begin with a dedicated desk or a shared bench. These workspaces offer flexible entry points for early-stage businesses, allowing founders and researchers to work alongside a wider community as their needs develop.",
      "es-US":
        "La innovación puede comenzar en un escritorio dedicado o un banco de trabajo compartido. Estos espacios ofrecen puntos de entrada flexibles para empresas en sus primeras etapas y permiten a emprendedores e investigadores trabajar junto a una comunidad más amplia mientras evolucionan sus necesidades.",
      "fr-FR":
        "L’innovation peut commencer à un bureau dédié ou à une paillasse partagée. Ces espaces offrent des points de départ souples aux jeunes entreprises et permettent aux fondateurs et chercheurs de travailler au sein d’une communauté plus large à mesure que leurs besoins évoluent.",
      ar: "قد يبدأ الابتكار من مكتب مخصص أو منضدة عمل مشتركة. وتوفر هذه المساحات نقاط انطلاق مرنة للشركات في مراحلها الأولى، وتتيح للمؤسسين والباحثين العمل ضمن مجتمع أوسع مع تطور احتياجاتهم.",
      "zh-CN":
        "创新可以从一个专属工位或共享实验台开始。这些空间为早期企业提供灵活的起点，让创业者和研究人员在需求发展时，与更广泛的社区一起工作。",
      "ja-JP":
        "イノベーションは、一つの専用デスクや共有ベンチから始まることもあります。こうした空間は、創業初期の企業に柔軟な出発点を提供し、創業者や研究者がコミュニティの一員として働きながら、変化するニーズに向き合えるようにします。",
      "pt-BR":
        "A inovação pode começar em uma mesa dedicada ou em uma bancada compartilhada. Esses espaços oferecem pontos de entrada flexíveis para negócios em estágio inicial, permitindo que empreendedores e pesquisadores trabalhem junto a uma comunidade maior conforme suas necessidades evoluem.",
    },
  },
  {
    id: "phone-wellness",
    roomCode: "C-5",
    title: "Phone Booths & Wellness Room",
    scripts: {
      "en-US":
        "Phone booths provide private spaces for calls and small meetings. The wellness room adds another supporting space within the workplace. Together, these areas help members move between shared activity, focused conversations, and time for themselves.",
      "es-US":
        "Las cabinas telefónicas ofrecen espacios privados para llamadas y pequeñas reuniones. La sala de bienestar añade otro espacio de apoyo dentro del lugar de trabajo. Estas áreas ayudan a alternar entre la actividad compartida, las conversaciones privadas y el tiempo personal.",
      "fr-FR":
        "Les cabines téléphoniques offrent des espaces privés pour les appels et les petites réunions. La salle de bien-être complète ces lieux de soutien au quotidien. Ensemble, ils permettent d’alterner entre activité partagée, conversations au calme et moments personnels.",
      ar: "توفر غرف المكالمات مساحات خاصة للاتصالات والاجتماعات الصغيرة. وتضيف غرفة العافية مساحة داعمة أخرى داخل مكان العمل. وتساعد هذه المناطق الأعضاء على الانتقال بين الأنشطة المشتركة والحوارات المركزة والوقت المخصص لأنفسهم.",
      "zh-CN":
        "电话间为通话和小型会议提供私密空间，健康休息室则为工作场所增添另一处支持性空间。这些区域帮助成员在共享活动、专注交流与个人时间之间灵活切换。",
      "ja-JP":
        "電話ブースは、通話や少人数の打ち合わせに使えるプライベートな空間です。ウェルネスルームも日々の仕事を支える場所の一つです。共同での活動、落ち着いた会話、自分のための時間を切り替える助けになります。",
      "pt-BR":
        "As cabines telefônicas oferecem privacidade para chamadas e pequenas reuniões. A sala de bem-estar acrescenta outro espaço de apoio ao ambiente de trabalho. Essas áreas ajudam os membros a alternar entre atividades compartilhadas, conversas com foco e momentos pessoais.",
    },
  },
  {
    id: "business-support",
    roomCode: "O-10",
    title: "Economic Development Partners",
    scripts: {
      "en-US":
        "Growing a business takes more than physical space. Economic development connections can help teams explore grants, research support, universities, regional programs, and business networks. The Connect Labs team can discuss relevant introductions; participation and funding depend on each program’s requirements.",
      "es-US":
        "Hacer crecer una empresa requiere más que espacio físico. Los contactos de desarrollo económico pueden ayudar a explorar subvenciones, apoyo a la investigación, universidades, programas regionales y redes empresariales. El equipo de Connect Labs puede orientar sobre contactos pertinentes; la participación y la financiación dependen de los requisitos de cada programa.",
      "fr-FR":
        "Faire grandir une entreprise demande plus qu’un espace. Les liens avec le développement économique peuvent aider à explorer les subventions, le soutien à la recherche, les universités, les programmes régionaux et les réseaux professionnels. L’équipe Connect Labs peut discuter des contacts pertinents ; la participation et les financements dépendent des conditions de chaque programme.",
      ar: "يتطلب نمو الأعمال أكثر من مساحة فعلية. ويمكن لاتصالات التنمية الاقتصادية أن تساعد الفرق على استكشاف المنح ودعم البحث والجامعات والبرامج الإقليمية وشبكات الأعمال. ويمكن لفريق كونكت لابز مناقشة جهات التواصل المناسبة؛ وتخضع المشاركة والتمويل لمتطلبات كل برنامج.",
      "zh-CN":
        "企业成长需要的不只是场地。经济发展领域的联系可以帮助团队了解资助、研究支持、大学、区域项目和商业网络。Connect Labs 团队可讨论相关引荐，具体参与和资金支持取决于各项目要求。",
      "ja-JP":
        "事業の成長には、場所だけでは足りません。経済開発分野のつながりを通じて、助成金、研究支援、大学、地域のプログラム、ビジネスネットワークを検討できます。Connect Labs の担当者が適切な紹介についてご相談に応じます。参加や資金提供は各制度の要件によります。",
      "pt-BR":
        "Fazer um negócio crescer exige mais do que espaço físico. As conexões de desenvolvimento econômico podem ajudar a explorar subsídios, apoio à pesquisa, universidades, programas regionais e redes empresariais. A equipe do Connect Labs pode conversar sobre contatos relevantes; a participação e o financiamento dependem dos requisitos de cada programa.",
    },
  },
  {
    id: "partnerships",
    roomCode: "C-2",
    title: "Investors & Advisors",
    scripts: {
      "en-US":
        "Investors, advisors, and strategic connections can help companies consider their next stage of growth. The Connect Labs ecosystem encourages conversations, shared experience, and introductions that may lead to new opportunities. These connections support exploration without promising investment or particular business outcomes.",
      "es-US":
        "Los inversores, asesores y contactos estratégicos pueden ayudar a las empresas a plantear su próxima etapa de crecimiento. El ecosistema de Connect Labs fomenta conversaciones, experiencias compartidas y presentaciones que pueden abrir oportunidades, sin prometer inversión ni resultados empresariales específicos.",
      "fr-FR":
        "Investisseurs, conseillers et contacts stratégiques peuvent aider les entreprises à réfléchir à leur prochaine étape. L’écosystème Connect Labs favorise les échanges, le partage d’expérience et les mises en relation susceptibles d’ouvrir des perspectives, sans garantir d’investissement ni de résultats commerciaux particuliers.",
      ar: "يمكن للمستثمرين والمستشارين والاتصالات الاستراتيجية مساعدة الشركات على التفكير في مرحلة نموها التالية. وتشجع منظومة كونكت لابز الحوار وتبادل الخبرات والتعارف الذي قد يفتح فرصاً جديدة، دون ضمان استثمارات أو نتائج تجارية محددة.",
      "zh-CN":
        "投资者、顾问和战略联系可以帮助企业思考下一阶段的发展。Connect Labs 生态鼓励交流、经验分享和引荐，为探索新机会提供支持，但不承诺投资或特定商业成果。",
      "ja-JP":
        "投資家やアドバイザー、戦略的なつながりは、企業が次の成長段階を考える助けになります。Connect Labs の環境は、対話や経験の共有、新しい機会につながる可能性のある紹介を促します。投資や特定の事業成果を約束するものではありません。",
      "pt-BR":
        "Investidores, mentores e conexões estratégicas podem ajudar as empresas a pensar na próxima fase de crescimento. O ecossistema do Connect Labs incentiva conversas, troca de experiências e apresentações que podem abrir oportunidades, sem prometer investimentos ou resultados comerciais específicos.",
    },
  },
  {
    id: "ecosystem",
    roomCode: "R720",
    title: "Company Ecosystem",
    scripts: {
      "en-US":
        "Startups, established companies, and growing businesses bring different experience to the same ecosystem. Working within one community creates opportunities to learn from one another, share perspectives, and develop connections beyond an individual company.",
      "es-US":
        "Las empresas emergentes, las consolidadas y los negocios en crecimiento aportan experiencias distintas a un mismo ecosistema. Trabajar en una comunidad crea oportunidades para aprender unos de otros, compartir perspectivas y desarrollar contactos más allá de cada empresa.",
      "fr-FR":
        "Jeunes entreprises, sociétés établies et structures en croissance apportent des expériences différentes au même écosystème. Une communauté commune permet d’apprendre les uns des autres, de partager les points de vue et de créer des liens au-delà de chaque entreprise.",
      ar: "تقدم الشركات الناشئة والمؤسسات الراسخة والأعمال المتنامية خبرات مختلفة ضمن منظومة واحدة. ويخلق العمل في مجتمع مشترك فرصاً للتعلم المتبادل وتبادل وجهات النظر وبناء علاقات تتجاوز حدود الشركة الواحدة.",
      "zh-CN":
        "初创企业、成熟公司和成长中的企业为同一个生态带来不同经验。共同在一个社区中工作，创造了相互学习、分享视角，以及建立企业之外联系的机会。",
      "ja-JP":
        "スタートアップ、既存企業、成長中の企業が、それぞれの経験を同じエコシステムに持ち寄ります。一つのコミュニティで働くことが、互いに学び、視点を共有し、自社の外へつながりを広げる機会を生みます。",
      "pt-BR":
        "Startups, empresas estabelecidas e negócios em crescimento trazem experiências diferentes ao mesmo ecossistema. Trabalhar em uma comunidade cria oportunidades para aprender uns com os outros, compartilhar perspectivas e desenvolver conexões além de cada empresa.",
    },
  },
  {
    id: "medical-devices",
    title: "Medical Device Innovation – IRCAD",
    scripts: {
      "en-US":
        "The tour brief describes plans for a medical device wing and an IRCAD in-residence initiative. These are planned developments, and their current operational status has not been confirmed for this preview. The Connect Labs team can share reviewed updates as the plans progress.",
      "es-US":
        "El contenido del recorrido describe planes para un ala de dispositivos médicos y una iniciativa de residencia de IRCAD. Son desarrollos previstos cuyo estado operativo actual no se ha confirmado para esta vista previa. El equipo de Connect Labs podrá compartir información revisada a medida que avancen los planes.",
      "fr-FR":
        "Le descriptif du parcours présente un projet d’aile dédiée aux dispositifs médicaux et une initiative IRCAD en résidence. Ces développements sont prévus, et leur situation opérationnelle actuelle n’a pas été confirmée pour cet aperçu. L’équipe Connect Labs pourra communiquer des informations validées à mesure de leur avancement.",
      ar: "يصف موجز الجولة خططاً لجناح للأجهزة الطبية ومبادرة إقامة تابعة لـ IRCAD. وهذه مشروعات مخطط لها، ولم تُؤكد حالتها التشغيلية الحالية لهذه المعاينة. ويمكن لفريق كونكت لابز مشاركة التحديثات المراجعة مع تقدم الخطط.",
      "zh-CN":
        "导览简报介绍了医疗器械专区和 IRCAD 驻地项目的规划。这些属于计划中的发展项目，本次预览尚未确认其当前运营状态。随着规划推进，Connect Labs 团队可分享经过审核的最新信息。",
      "ja-JP":
        "ツアーの概要では、医療機器専用エリアと IRCAD の常駐型プログラムの計画が紹介されています。いずれも計画中の取り組みであり、このプレビューでは現在の運営状況は確認されていません。進展に応じた確認済みの情報は、Connect Labs の担当者からご案内します。",
      "pt-BR":
        "O resumo do percurso descreve planos para uma ala de dispositivos médicos e uma iniciativa IRCAD em residência. São desenvolvimentos planejados, e seu estágio operacional atual não foi confirmado para esta prévia. A equipe do Connect Labs poderá compartilhar atualizações revisadas conforme os planos avançarem.",
    },
  },
  {
    id: "shared-equipment",
    roomCode: "L-1",
    title: "Shared Equipment & Rent-by-Bench",
    scripts: {
      "en-US":
        "Shared laboratory equipment and rent-by-bench opportunities offer another way to explore laboratory work without taking on a complete private lab. Teams can discuss the resources their projects need with Connect Labs. Equipment, access arrangements, and current availability should be confirmed before planning work.",
      "es-US":
        "Los equipos compartidos y el alquiler por banco de laboratorio ofrecen otra forma de realizar trabajo experimental sin contratar un laboratorio privado completo. Los equipos pueden conversar con Connect Labs sobre los recursos de sus proyectos. Deben confirmarse los equipos, las condiciones de acceso y la disponibilidad antes de planificar el trabajo.",
      "fr-FR":
        "Les équipements partagés et la location de paillasse proposent une autre façon d’aborder le travail de laboratoire sans disposer d’un laboratoire privé complet. Les équipes peuvent discuter de leurs besoins avec Connect Labs. Les équipements, les modalités d’accès et les disponibilités doivent être confirmés avant de planifier les travaux.",
      ar: "توفر المعدات المخبرية المشتركة وفرص استئجار منضدة مختبر طريقة أخرى لاستكشاف العمل المخبري دون الالتزام بمختبر خاص كامل. ويمكن للفرق مناقشة الموارد التي تحتاجها مشروعاتها مع كونكت لابز. ويجب تأكيد المعدات وترتيبات الوصول والتوافر الحالي قبل التخطيط للعمل.",
      "zh-CN":
        "共享实验设备和按实验台租赁的方式，让团队无需租用完整的独立实验室，也能探索实验工作。团队可以与 Connect Labs 讨论项目所需资源。在规划工作前，应确认设备、使用安排和当前可用情况。",
      "ja-JP":
        "共有の実験機器とベンチ単位の利用は、個室ラボ全体を借りずに実験に取り組むための選択肢です。必要な資源について Connect Labs にご相談いただけます。作業を計画する前に、機器、利用条件、現在の空き状況をご確認ください。",
      "pt-BR":
        "Os equipamentos compartilhados e o aluguel de bancadas oferecem outra forma de explorar o trabalho experimental sem assumir um laboratório privativo completo. As equipes podem discutir os recursos necessários com o Connect Labs. Equipamentos, condições de acesso e disponibilidade devem ser confirmados antes do planejamento.",
    },
  },
  {
    id: "meeting-spaces",
    roomCode: "C-2",
    title: "Huddle & Conference Rooms",
    scripts: {
      "en-US":
        "Huddle and conference rooms give teams places to meet, plan, and present. Monitors and presentation facilities support collaborative work, from a small discussion to a larger team session.",
      "es-US":
        "Las salas de reunión y conferencias ofrecen lugares para reunirse, planificar y presentar. Los monitores y las instalaciones para presentaciones apoyan la colaboración, desde una conversación pequeña hasta una sesión de equipo.",
      "fr-FR":
        "Les salles de réunion et de conférence permettent de se retrouver, de planifier et de présenter. Les écrans et les équipements de présentation soutiennent la collaboration, d’une petite discussion à une séance d’équipe.",
      ar: "تمنح غرف الاجتماعات والمؤتمرات الفرق أماكن للقاء والتخطيط وتقديم العروض. وتدعم الشاشات وتجهيزات العرض العمل التعاوني، من نقاش صغير إلى جلسة فريق أكبر.",
      "zh-CN":
        "小组会议室与会议空间为团队见面、规划和展示提供场所。显示器和演示设施支持从小型讨论到团队会议的协作。",
      "ja-JP":
        "ハドルルームと会議室は、打ち合わせ、計画、発表のための空間です。モニターやプレゼンテーション設備が、少人数の話し合いからチームの会議まで協働を支えます。",
      "pt-BR":
        "As salas de reunião e conferência oferecem lugares para se reunir, planejar e apresentar. Monitores e instalações para apresentações apoiam a colaboração, de uma conversa pequena a uma sessão maior.",
    },
  },
  {
    id: "closing",
    roomCode: "C-1",
    title: "Closing – The Connect Labs Experience",
    scripts: {
      "en-US":
        "Thank you for exploring Connect Labs at The Pearl. The experience brings together workspaces, laboratories, shared resources, and a community of people developing ideas. Continue exploring at your own pace, or speak with the team about the spaces and opportunities that may fit your next step.",
      "es-US":
        "Gracias por conocer Connect Labs en The Pearl. La experiencia reúne espacios de trabajo, laboratorios, recursos compartidos y una comunidad que desarrolla ideas. Continúe explorando a su ritmo o converse con el equipo sobre los espacios y las oportunidades que podrían acompañar su próximo paso.",
      "fr-FR":
        "Merci d’avoir découvert Connect Labs à The Pearl. Cette expérience réunit espaces de travail, laboratoires, ressources partagées et une communauté qui développe des idées. Poursuivez votre visite à votre rythme ou échangez avec l’équipe sur les lieux et les possibilités qui pourraient accompagner votre prochaine étape.",
      ar: "شكراً لاستكشاف كونكت لابز في ذا بيرل. تجمع هذه التجربة مساحات العمل والمختبرات والموارد المشتركة ومجتمعاً من الأشخاص الذين يطورون الأفكار. واصلوا الاستكشاف بالوتيرة التي تناسبكم، أو تحدثوا مع الفريق عن المساحات والفرص المناسبة لخطوتكم المقبلة.",
      "zh-CN":
        "感谢您探索 The Pearl 的 Connect Labs。这里的体验融合了工作空间、实验室、共享资源，以及不断发展创意的社区。欢迎按自己的节奏继续探索，或与团队讨论适合您下一阶段的空间与机会。",
      "ja-JP":
        "The Pearl の Connect Labs をご覧いただき、ありがとうございます。仕事場、ラボ、共有資源、そしてアイデアを育てる人々のコミュニティが、この体験をつくっています。ご自分のペースで探索を続けるか、次の一歩に合う空間や可能性について担当者にご相談ください。",
      "pt-BR":
        "Obrigado por conhecer o Connect Labs no The Pearl. Essa experiência reúne espaços de trabalho, laboratórios, recursos compartilhados e uma comunidade de pessoas que desenvolvem ideias. Continue explorando no seu ritmo ou converse com a equipe sobre espaços e oportunidades para sua próxima etapa.",
    },
  },
];

export const QUICK_TOUR_IDS = [
  "welcome-cafe",
  "wet-laboratories",
  "shared-workspaces",
  "meeting-spaces",
  "closing",
];

export function isCanonicalDraftItinerary(draft?: GuidedTourDraft) {
  return draft?.itinerary !== "custom";
}

export function orderedDraftTourStops(draft?: GuidedTourDraft): DraftStop[] {
  if (draft?.tourState) return [];
  const removed = new Set(draft?.removedStopIds ?? []);
  if (Array.isArray(draft?.frozenStopIds)) {
    for (const id of draft.deletedStopIds || []) removed.add(id);
    const allowed = new Set([
      ...draft.frozenStopIds,
      ...(draft.locationStopIds || []),
    ]);
    return [...new Set([...draft.order, ...allowed])].flatMap((id) => {
      if (!allowed.has(id) || removed.has(id)) return [];
      const stop = draft.serverStopDefaults?.[id] || draft.customStops?.[id];
      return stop?.id === id ? [stop] : [];
    });
  }
  // Old browser drafts can contain reordered/deleted stops. Preserve those
  // edits for the custom itinerary without changing the required visitor route.
  if (isCanonicalDraftItinerary(draft)) {
    const reference = DRAFT_TOUR_STOPS.filter((stop) => !removed.has(stop.id));
    if (!Array.isArray(draft?.locationStopIds)) return reference;
    const added = draft.locationStopIds.flatMap((id) => {
      const stop = draft.customStops?.[id];
      return stop &&
        stop.id === id &&
        id.startsWith("custom:") &&
        !removed.has(id)
        ? [stop]
        : [];
    });
    const map = new Map(
      [...reference, ...added].map((stop) => [stop.id, stop]),
    );
    return [...new Set([...draft.order, ...map.keys()])].flatMap((id) => {
      const stop = map.get(id);
      return stop ? [stop] : [];
    });
  }
  const stops = new Map(DRAFT_TOUR_STOPS.map((stop) => [stop.id, stop]));
  for (const custom of Object.values(draft?.customStops ?? {})) {
    if (custom?.id?.startsWith("custom:") && !stops.has(custom.id))
      stops.set(custom.id, custom);
  }
  const deleted = new Set([...(draft?.deletedStopIds ?? []), ...removed]);
  const orderedIds = [...(draft?.order ?? []), ...stops.keys()];
  return [...new Set(orderedIds)].flatMap((id) => {
    const stop = stops.get(id);
    return stop && !deleted.has(id) ? [stop] : [];
  });
}

export function buildDraftNarratedTour(
  data: Data,
  scan: Row,
  mode: NarratedTourMode,
  draft?: GuidedTourDraft,
) {
  const canonical = isCanonicalDraftItinerary(draft);
  const wanted = orderedDraftTourStops(draft).filter(
    (stop) =>
      canonical ||
      mode === "complete" ||
      (draft?.stops[stop.id]?.includeInQuick ??
        QUICK_TOUR_IDS.includes(stop.id)),
  );
  const missing: string[] = [];
  const stops: NarratedTour["stops"] = [];
  for (const item of wanted) {
    const edit = draft?.stops[item.id];
    const source =
      edit?.locationSource !== undefined
        ? resolveTourLocation(
            data,
            scan,
            edit.locationSource,
            draft?.pointsOfInterest,
          )
        : undefined;
    const sourceError =
      (edit && tourLocationMetadataError(edit)) ||
      source?.error ||
      (edit?.locationSource?.equipmentIds?.some(
        (id) =>
          !isDraftCameraSequence(edit.cameraSequence) ||
          !edit.cameraSequence.points.some(
            (point) => point.id === `equipment:${id}`,
          ),
      )
        ? "Capture a verified view for every selected equipment item before playing this showcase."
        : "") ||
      approvedEquipmentViewError(
        data,
        scan,
        [
          edit?.viewpoint,
          ...(isDraftCameraSequence(edit?.cameraSequence)
            ? edit.cameraSequence.points
            : []
          ).map((point) => point.viewpoint),
        ].filter((view): view is NonNullable<typeof view> => Boolean(view)),
      );
    const textOnly = draft?.playbackMode !== "recorded";
    const englishScript = (
      (textOnly && edit?.descriptions?.["en-US"]) ||
      edit?.scripts?.["en-US"] ||
      item.scripts["en-US"]
    )?.trim();
    const room = data.spaces.find(
      (row) =>
        Boolean(edit?.roomId) &&
        row.id === edit?.roomId &&
        row.building_id === scan.building_id &&
        row.public_published === true &&
        data.floors.some(
          (floor) =>
            floor.id === row.floor_id && floor.public_published === true,
        ) &&
        data.scan_floors.some(
          (link) => link.scan_id === scan.id && link.floor_id === row.floor_id,
        ) &&
        !row.archived_at,
    );
    const viewpoint = room && roomViewpoint(data, scan, room.id);
    const captured = edit?.viewpoint || source?.choice?.viewpoint;
    const direct =
      captured &&
      captured.scanId === scan.id &&
      captured.buildingId === scan.building_id &&
      captured.modelId === scan.model_id &&
      isCapturedSequenceViewpoint(captured) &&
      data.floors.some(
        (floor) =>
          floor.id === captured.floorId && floor.public_published === true,
      ) &&
      data.scan_floors.some(
        (link) =>
          link.scan_id === scan.id && link.floor_id === captured.floorId,
      );
    const sequence =
      edit?.cameraSequence !== undefined
        ? compileCameraSequence(edit.cameraSequence, {
            buildingId: String(scan.building_id),
            scanId: String(scan.id),
            modelId: String(scan.model_id),
            publishedFloorIds: data.floors
              .filter(
                (floor) =>
                  floor.building_id === scan.building_id &&
                  floor.public_published === true &&
                  data.scan_floors.some(
                    (link) =>
                      link.scan_id === scan.id && link.floor_id === floor.id,
                  ),
              )
              .map((floor) => String(floor.id)),
          })
        : undefined;
    const entryId = sequence?.plan?.actions.find(
      (action) => action.type === "navigate",
    )?.pointId;
    const entry = sequence?.plan?.points.find(
      (point) => point.id === entryId,
    )?.viewpoint;
    // Existing Quick Setup uses its captured pose unchanged. Advanced setup
    // supplies a validated entry point without rewriting that original mapping.
    const rotationX = Number(
      entry
        ? entry.rotationX
        : direct
          ? captured.rotationX
          : viewpoint?.rotation_x,
    );
    const rotationY = Number(
      entry
        ? entry.rotationY
        : direct
          ? captured.rotationY
          : viewpoint?.rotation_y,
    );
    const cameraValid =
      Number.isFinite(rotationX) &&
      Math.abs(rotationX) <= 90 &&
      Number.isFinite(rotationY) &&
      Math.abs(rotationY) <= 360;
    const placementVerified = sequence
      ? Boolean(sequence.plan && entry)
      : edit?.locationReviewed === true &&
        Boolean((room && viewpoint) || direct) &&
        cameraValid;
    const verified =
      !sourceError &&
      (!source ||
        edit?.locationReviewed === true ||
        Boolean(sequence?.plan && entry)) &&
      placementVerified;
    const locationPendingReason =
      sourceError ||
      sequence?.error ||
      (!edit?.locationReviewed
        ? "Confirm that this panorama and camera direction show the correct tour stop."
        : "Choose a valid viewpoint on this scan and a published floor, then review its camera direction.");
    if (!verified || !englishScript) missing.push(item.title);
    const tracks = Object.fromEntries(
      Object.entries(item.scripts).flatMap(([language, narration]) => {
        const code = language as TourLanguage;
        const script = (
          (textOnly && edit?.descriptions?.[code]) ||
          edit?.scripts?.[code] ||
          narration
        )?.trim();
        // Missing translations remain pending instead of speaking English
        // under another language's label.
        if (!script) return [];
        return [
          [
            language,
            {
              storagePath: "",
              durationMs: 0,
              title:
                edit?.titles?.[code] ||
                translatedTitles[item.id]?.[code] ||
                edit?.titles?.["en-US"] ||
                item.title,
              description: edit?.descriptions?.[code] || script,
              narration: script,
              audioDescription: edit?.audioDescriptions?.[code] || script,
              captions: [],
              cues: [],
            },
          ],
        ];
      }),
    ) as NarratedTour["stops"][number]["tracks"];
    stops.push({
      id: `draft:${item.id}`,
      sequence: stops.length + 1,
      buildingId: String(scan.building_id),
      scanId: String(scan.id),
      floorId: verified
        ? String(
            entry ? entry.floorId : direct ? captured.floorId : room?.floor_id,
          )
        : "",
      modelId: String(scan.model_id),
      sweepId: verified
        ? String(
            entry
              ? entry.sweepId
              : direct
                ? captured.sweepId
                : viewpoint?.sweep_id,
          )
        : "",
      rotationX: verified ? rotationX : 0,
      rotationY: verified ? rotationY : 0,
      roomId:
        verified && source?.choice?.type === "existing_space"
          ? source.choice.id
          : verified && !entry && !direct
            ? room?.id
            : undefined,
      cameraSequence: sourceError ? undefined : sequence?.plan,
      cameraSequenceError: sourceError || sequence?.error,
      locationStatus: verified ? "verified" : "pending",
      locationPendingReason: verified ? undefined : locationPendingReason,
      camera: {
        preset: "full-space-overview",
        pointADegrees: 300,
        pointBDegrees: 0,
        direction: 1,
        rotationDurationMs: 0,
        finalHoldMs: 0,
        transitionDurationMs: 2200,
        pauseMs: 500,
      },
      tracks,
    });
  }
  return {
    tour: {
      id: `draft:${mode}`,
      versionId: "local-draft",
      mode: canonical ? "complete" : mode,
      modelId: String(scan.model_id),
      scanId: String(scan.id),
      stops,
    } satisfies NarratedTour,
    missing,
  };
}

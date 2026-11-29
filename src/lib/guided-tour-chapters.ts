import type { TourLanguage } from "./narrated-tour";

export const GUIDED_TOUR_CHAPTERS = [
  { start: 0, end: 4 },
  { start: 5, end: 8 },
  { start: 9, end: 12 },
  { start: 13, end: 15 },
] as const;

const titles: Record<TourLanguage, readonly string[]> = {
  "en-US": [
    "Welcome & Community",
    "Spaces & Facilities",
    "Innovation Ecosystem",
    "Collaboration & Next Steps",
  ],
  "es-US": [
    "Bienvenida y comunidad",
    "Espacios e instalaciones",
    "Ecosistema de innovación",
    "Colaboración y próximos pasos",
  ],
  "fr-FR": [
    "Accueil et communauté",
    "Espaces et installations",
    "Écosystème d’innovation",
    "Collaboration et prochaines étapes",
  ],
  ar: [
    "الترحيب والمجتمع",
    "المساحات والمرافق",
    "منظومة الابتكار",
    "التعاون والخطوات التالية",
  ],
  "zh-CN": ["欢迎与社区", "空间与设施", "创新生态", "合作与下一步"],
  "ja-JP": [
    "歓迎とコミュニティ",
    "スペースと設備",
    "イノベーションのエコシステム",
    "協働と次のステップ",
  ],
  "pt-BR": [
    "Boas-vindas e comunidade",
    "Espaços e instalações",
    "Ecossistema de inovação",
    "Colaboração e próximos passos",
  ],
};

export function guidedTourChapter(index: number, language: TourLanguage) {
  const chapterIndex = GUIDED_TOUR_CHAPTERS.findIndex(
    (chapter) => index >= chapter.start && index <= chapter.end,
  );
  return chapterIndex < 0
    ? null
    : {
        index: chapterIndex,
        title: titles[language][chapterIndex],
        ...GUIDED_TOUR_CHAPTERS[chapterIndex],
      };
}

export const guidedTourCompletionCopy: Record<
  TourLanguage,
  {
    title: string;
    subtitle: string;
    labs: string;
    offices: string;
    equipment: string;
    contact: string;
    continue: string;
    replay: string;
  }
> = {
  "en-US": {
    title: "Thank You for Exploring ConnectLabs",
    subtitle:
      "Discover the right environment for your next stage of innovation.",
    labs: "Explore Available Labs",
    offices: "Explore Available Offices",
    equipment: "Explore Equipment",
    contact: "Contact Our Team",
    continue: "Continue Exploring",
    replay: "Replay Tour",
  },
  "es-US": {
    title: "Gracias por explorar ConnectLabs",
    subtitle:
      "Descubra el entorno adecuado para su próxima etapa de innovación.",
    labs: "Ver laboratorios disponibles",
    offices: "Ver oficinas disponibles",
    equipment: "Explorar equipos",
    contact: "Contactar al equipo",
    continue: "Seguir explorando",
    replay: "Repetir la visita",
  },
  "fr-FR": {
    title: "Merci d’avoir exploré ConnectLabs",
    subtitle:
      "Découvrez l’environnement adapté à votre prochaine étape d’innovation.",
    labs: "Voir les laboratoires disponibles",
    offices: "Voir les bureaux disponibles",
    equipment: "Explorer les équipements",
    contact: "Contacter l’équipe",
    continue: "Continuer l’exploration",
    replay: "Revoir la visite",
  },
  ar: {
    title: "شكراً لاستكشاف كونكت لابز",
    subtitle: "اكتشف البيئة المناسبة لمرحلتك المقبلة من الابتكار.",
    labs: "استكشف المختبرات المتاحة",
    offices: "استكشف المكاتب المتاحة",
    equipment: "استكشف المعدات",
    contact: "تواصل مع فريقنا",
    continue: "واصل الاستكشاف",
    replay: "أعد الجولة",
  },
  "zh-CN": {
    title: "感谢探索 ConnectLabs",
    subtitle: "寻找适合您下一阶段创新发展的环境。",
    labs: "查看可用实验室",
    offices: "查看可用办公室",
    equipment: "探索设备",
    contact: "联系我们的团队",
    continue: "继续探索",
    replay: "重播导览",
  },
  "ja-JP": {
    title: "ConnectLabs をご覧いただきありがとうございます",
    subtitle: "次のイノベーションにふさわしい環境を見つけましょう。",
    labs: "利用可能なラボを見る",
    offices: "利用可能なオフィスを見る",
    equipment: "設備を見る",
    contact: "チームに連絡",
    continue: "探索を続ける",
    replay: "ツアーを再生",
  },
  "pt-BR": {
    title: "Obrigado por explorar o ConnectLabs",
    subtitle: "Encontre o ambiente ideal para sua próxima etapa de inovação.",
    labs: "Ver laboratórios disponíveis",
    offices: "Ver escritórios disponíveis",
    equipment: "Explorar equipamentos",
    contact: "Fale com nossa equipe",
    continue: "Continuar explorando",
    replay: "Repetir o tour",
  },
};

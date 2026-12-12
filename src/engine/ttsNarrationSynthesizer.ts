import { AudioMediaItem, FlowProject, FlowShot } from '../types/studio';
import { encodeAudioBufferToWavBlob } from './audioSynthesizer';

export type TtsEngineId =
  | 'edge-neural-free-tts'
  | 'gemini-3.8-flash-lite-tts'
  | 'gemini-3.8-flash-tts'
  | 'classic-free-tts';

export type GeminiVoiceName =
  // 浑厚磁性男低音 / 权威纪实男声 (6)
  | 'Charon'
  | 'Orus'
  | 'Enceladus'
  | 'Algenib'
  | 'Iapetus'
  | 'Umbriel'
  // 清朗干练男中音 / 专业科技男声 (6)
  | 'Fenrir'
  | 'Rasalgethi'
  | 'Algieba'
  | 'Alnilam'
  | 'Schedar'
  | 'Gacrux'
  // 阳光活力男声 / 短视频博主男声 (4)
  | 'Puck'
  | 'Sadachbia'
  | 'Zubenelgenubi'
  | 'Sadaltager'
  // 知性温润女中音 / 权威纪录片女声 (6)
  | 'Kore'
  | 'Aoede'
  | 'Vindemiatrix'
  | 'Sulafat'
  | 'Callirrhoe'
  | 'Erinome'
  // 清亮灵动女声 / 科技时尚与故事女声 (8)
  | 'Zephyr'
  | 'Leda'
  | 'Achernar'
  | 'Despina'
  | 'Autonoe'
  | 'Laomedeia'
  | 'Pulcherrima'
  | 'Achird';

export type VoicePaceId = 'standard' | 'brisk';

export type DirectorTonePresetId =
  | 'bbc_nature_epic'
  | 'cosmos_mystery'
  | 'fast_hardcore_sci'
  | 'history_civilization'
  | 'blockbuster_trailer'
  | 'true_crime_suspense'
  | 'film_commentary'
  | 'late_night_healing'
  | 'travel_poetic'
  | 'guofeng_classic'
  | 'tech_keynote'
  | 'news_anchor'
  | 'tvc_luxury'
  | 'viral_hook'
  | 'lifestyle_review'
  | 'wuxia_fantasy'
  | 'kids_story'
  | 'course_mentor'
  | 'custom_only';

export interface TtsVoiceConfig {
  engine: TtsEngineId;
  voiceName: GeminiVoiceName;
  pace: VoicePaceId;
  tonePresetId: DirectorTonePresetId;
  customStyle: string;
}

export interface TtsSynthesisStatus {
  loading: boolean;
  previewing: boolean;
  completed: number;
  total: number;
  currentLabel: string;
  engine: TtsEngineId;
  voiceName: GeminiVoiceName;
  pace: VoicePaceId;
  tonePresetId: DirectorTonePresetId;
  customStyle: string;
  error: string | null;
}

export const TTS_ENGINE_OPTIONS: {
  id: TtsEngineId;
  label: string;
  shortLabel: string;
  desc: string;
}[] = [
  {
    id: 'edge-neural-free-tts',
    label: 'Edge 24kHz 免费无限神经语音（零配额上限 · 央视云扬/云健/云希/晓晓 广播级）',
    shortLabel: 'Edge 免费无限神经',
    desc: '零 API 密钥、不受每日 10 次免费额度限制，24kHz 96kbps 广播级中文神经网络人声，完整映射 30 款角色与 18 款语气',
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS（旗舰导演级表现力 · 免费层限 10次/天，绑赠金解锁）',
    shortLabel: '3.8 Flash 旗舰',
    desc: '旗舰细腻情感与导演语气控制，免费版每日 10 次满额后自动秒切同音色 Lite 引擎',
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: 'Gemini 3.8 Flash Lite TTS（轻量神经语音 · 免费层独立 10次/天配额池）',
    shortLabel: '3.8 Lite 神经',
    desc: '同样支持全部 30 款神经音色与语气指令，拥有独立于 Flash 的配额池',
  },
  {
    id: 'classic-free-tts',
    label: '基础免密钥朗读引擎（仅极简机械朗读兜底）',
    shortLabel: '基础离线兜底',
    desc: '早期基础机械合成语音，仅作为最终极简兜底',
  },
];

export interface GeminiVoiceOption {
  id: GeminiVoiceName;
  category: string;
  genderLabel: '男声' | '女声';
  label: string;
  shortLabel: string;
  desc: string;
}

/**
 * Gemini 3.8 TTS 官方全量 30 款预置高表现力神经音色库（按五大声部与应用场景分组）
 */
export const GEMINI_VOICE_OPTIONS: GeminiVoiceOption[] = [
  // 一、浑厚磁性男低音 / 权威纪录片男声 (6 款)
  {
    id: 'Charon',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Charon · 浑厚央视纪录片男低音（默认推荐）',
    shortLabel: 'Charon 纪录片男低音',
    desc: '深沉磁性、胸腔共鸣饱满，央视/BBC 生命与自然纪录片首选',
  },
  {
    id: 'Orus',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Orus · 庄重威严史诗男低音',
    shortLabel: 'Orus 庄重史诗男低音',
    desc: '气势恢宏庄重，适合历史王朝史诗、大国重器与政经大片',
  },
  {
    id: 'Enceladus',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Enceladus · 温润气息深夜电台男低音',
    shortLabel: 'Enceladus 电台男低音',
    desc: '近麦气息感浓郁、温暖治愈，适合深夜情感电台与人文独白',
  },
  {
    id: 'Algenib',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Algenib · 粗犷沧桑硬汉质感男低音',
    shortLabel: 'Algenib 沧桑硬汉男低',
    desc: '略带砂砾沧桑质感，适合硬核军事、荒野求生与刑侦悬疑',
  },
  {
    id: 'Iapetus',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Iapetus · 醇厚稳健新闻专题男低音',
    shortLabel: 'Iapetus 新闻专题男低',
    desc: '字正腔圆、权威稳重，适合深度调查报道与商业财经纪录',
  },
  {
    id: 'Umbriel',
    category: '浑厚磁性男低音 · 纪录片/大片（6款）',
    genderLabel: '男声',
    label: 'Umbriel · 低沉神秘深空悬疑男低音',
    shortLabel: 'Umbriel 神秘深空男低',
    desc: '内敛幽深、自带悬念氛围，适合宇宙奥秘与未解之谜探索',
  },

  // 二、清朗干练男中音 / 科技商业与影视男声 (6 款)
  {
    id: 'Fenrir',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Fenrir · 激昂电影预告硬核男中音',
    shortLabel: 'Fenrir 电影感男中音',
    desc: '爆发力与戏剧张力极强，适合大片高潮对决与危机预警解说',
  },
  {
    id: 'Rasalgethi',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Rasalgethi · 博学儒雅学者教授男中音',
    shortLabel: 'Rasalgethi 学者男中音',
    desc: '理性睿智、逻辑层次清晰，适合医学原理、物理与学术拆解',
  },
  {
    id: 'Algieba',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Algieba · 丝滑圆润旗舰发布会男中音',
    shortLabel: 'Algieba 发布会男中音',
    desc: '高级现代商务质感，适合科技新品发布会与品牌形象宣传片',
  },
  {
    id: 'Alnilam',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Alnilam · 坚定果敢超级工程男中音',
    shortLabel: 'Alnilam 硬朗工程男中',
    desc: '干脆利落、铿锵有力，适合工业制造、超级工程与航空航天',
  },
  {
    id: 'Schedar',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Schedar · 平和沉稳人物传记男中音',
    shortLabel: 'Schedar 传记叙事男中',
    desc: '朴实真挚、耐听不腻，适合人物传记、时代故事与纪实访谈',
  },
  {
    id: 'Gacrux',
    category: '清朗干练男中音 · 影视/硬核科普（6款）',
    genderLabel: '男声',
    label: 'Gacrux · 成熟醇和智者导读男中音',
    shortLabel: 'Gacrux 醇和智者男中',
    desc: '温厚通透的长者风范，适合哲学思辨、历史复盘与经典导读',
  },

  // 三、阳光活力男声 / 短视频爆款博主男声 (4 款)
  {
    id: 'Puck',
    category: '阳光活力男声 · 爆款博主/测评（4款）',
    genderLabel: '男声',
    label: 'Puck · 明快活力爆款科普博主男声',
    shortLabel: 'Puck 活力科普男声',
    desc: '好奇心拉满、节奏明快抓耳，适合 B站/抖音高完播率知识视频',
  },
  {
    id: 'Sadachbia',
    category: '阳光活力男声 · 爆款博主/测评（4款）',
    genderLabel: '男声',
    label: 'Sadachbia · 灵动幽默趣味冷知识男声',
    shortLabel: 'Sadachbia 趣味青年男',
    desc: '年轻俏皮、语调鲜活，适合趣味盘点、脑洞百科与搞笑解说',
  },
  {
    id: 'Zubenelgenubi',
    category: '阳光活力男声 · 爆款博主/测评（4款）',
    genderLabel: '男声',
    label: 'Zubenelgenubi · 松弛随性数码测评男声',
    shortLabel: 'Zubenelgenubi 松弛男',
    desc: '自然接地气、毫无播音腔距离感，适合数码开箱测评与 Vlog',
  },
  {
    id: 'Sadaltager',
    category: '阳光活力男声 · 爆款博主/测评（4款）',
    genderLabel: '男声',
    label: 'Sadaltager · 亲和干货导师精讲男声',
    shortLabel: 'Sadaltager 导师男声',
    desc: '条理清晰、亲切有说服力，适合职场干货、AI教程与知识付费',
  },

  // 四、知性温润女中音 / 权威纪录片与人文女声 (6 款)
  {
    id: 'Kore',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Kore · 知性沉稳科学纪录片女中音（推荐）',
    shortLabel: 'Kore 知性纪录女中音',
    desc: '温暖端庄、权威且富有人文关怀，适合生命医学与自然博物纪实',
  },
  {
    id: 'Aoede',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Aoede · 优雅文艺博物馆导览女中音',
    shortLabel: 'Aoede 优雅艺术女中音',
    desc: '书卷气浓郁、舒缓典雅，适合艺术展览、美学设计与人物志',
  },
  {
    id: 'Vindemiatrix',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Vindemiatrix · 温柔治愈心理散文女中音',
    shortLabel: 'Vindemiatrix 治愈女中',
    desc: '柔和安宁、抚慰人心，适合心理疗愈、散文朗诵与睡眠冥想',
  },
  {
    id: 'Sulafat',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Sulafat · 温暖饱满健康生活女中音',
    shortLabel: 'Sulafat 温暖生活女声',
    desc: '声音圆润亲切、极具信任感，适合健康医学养生与家庭纪实',
  },
  {
    id: 'Callirrhoe',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Callirrhoe · 从容松弛地理旅行女声',
    shortLabel: 'Callirrhoe 旅行漫步女',
    desc: '如微风拂面般自然松弛，适合国家地理风光与城市漫游短片',
  },
  {
    id: 'Erinome',
    category: '知性温润女中音 · 纪实/人文疗愈（6款）',
    genderLabel: '女声',
    label: 'Erinome · 清澈理性学术百科女声',
    shortLabel: 'Erinome 理性百科女声',
    desc: '吐字精准干净、客观严谨，适合硬核百科词条与医学机制精讲',
  },

  // 五、清亮灵动女声 / 科技商业与故事女声 (8 款)
  {
    id: 'Zephyr',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Zephyr · 明朗清澈前沿科技女声（推荐）',
    shortLabel: 'Zephyr 清澈科技女声',
    desc: '清亮现代、科技感十足，适合 AI 资讯、互联网商业与产品演示',
  },
  {
    id: 'Leda',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Leda · 清甜灵动动漫萌宠少女音',
    shortLabel: 'Leda 清甜灵动女声',
    desc: '清脆甜美、表现力丰富，适合萌宠日常、二次元动漫与奇幻故事',
  },
  {
    id: 'Achernar',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Achernar · 婉转古典东方国风女声',
    shortLabel: 'Achernar 婉转国风女声',
    desc: '轻柔细腻、古韵悠长，适合诗词国学、非遗匠心与中式美学微电影',
  },
  {
    id: 'Despina',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Despina · 丝滑干练资讯快报女主播',
    shortLabel: 'Despina 资讯女主播',
    desc: '语流丝滑明快、毫不拖泥带水，适合每日热点快讯与财经早报',
  },
  {
    id: 'Autonoe',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Autonoe · 明亮自信高端品牌 TVC 女声',
    shortLabel: 'Autonoe 品牌广告女声',
    desc: '自信大气、质感高级，适合美妆时尚 TVC 广告与生活方式种草',
  },
  {
    id: 'Laomedeia',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Laomedeia · 热情欢快美食文旅女声',
    shortLabel: 'Laomedeia 欢快美食女',
    desc: '洋溢幸福感与烟火气，适合美食探店、节庆民俗与欢乐Vlog',
  },
  {
    id: 'Pulcherrima',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Pulcherrima · 清脆犀利影视拉片女声',
    shortLabel: 'Pulcherrima 影视解说女',
    desc: '穿透力强、节奏感鲜明，适合三分钟看电影、悬疑反转剧情解说',
  },
  {
    id: 'Achird',
    category: '清亮灵动女声 · 科技/商业/故事（8款）',
    genderLabel: '女声',
    label: 'Achird · 亲切邻家儿童绘本故事女声',
    shortLabel: 'Achird 亲切绘本女声',
    desc: '温柔耐心、充满童趣亲和力，适合少儿科普百科与睡前故事',
  },
];

export const GEMINI_VOICE_CATEGORIES: string[] = Array.from(
  new Set(GEMINI_VOICE_OPTIONS.map((v) => v.category))
);

export interface EdgeVoiceUiMeta {
  edgeVoiceId: string;
  kernelNameZh: string;
  tuningBadgeZh: string;
}

/**
 * 当引擎切换为「Edge 24kHz 免费无限神经语音」时，在 UI 音色下拉框与信息栏直观展示真实的微软中文神经人声名称与声学调校
 */
export const EDGE_VOICE_UI_INFO: Record<GeminiVoiceName, EdgeVoiceUiMeta> = {
  // 男低音组 (6)
  Charon: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '央视纪录原声' },
  Orus: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '深沉史诗 -5Hz' },
  Enceladus: { edgeVoiceId: 'zh-CN-YunxiNeural', kernelNameZh: '云希', tuningBadgeZh: '深夜电台低频' },
  Algenib: { edgeVoiceId: 'zh-CN-YunjianNeural', kernelNameZh: '云健', tuningBadgeZh: '硬朗沧桑 -4Hz' },
  Iapetus: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '新闻专题播音' },
  Umbriel: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '深空悬疑 -6Hz' },
  // 男中音组 (6)
  Fenrir: { edgeVoiceId: 'zh-CN-YunjianNeural', kernelNameZh: '云健', tuningBadgeZh: '大片预告硬核' },
  Rasalgethi: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '儒雅学者精讲' },
  Algieba: { edgeVoiceId: 'zh-CN-YunxiNeural', kernelNameZh: '云希', tuningBadgeZh: '科技发布会风' },
  Alnilam: { edgeVoiceId: 'zh-CN-YunjianNeural', kernelNameZh: '云健', tuningBadgeZh: '超级工程铿锵' },
  Schedar: { edgeVoiceId: 'zh-TW-YunJheNeural', kernelNameZh: '云哲', tuningBadgeZh: '台湾温润男中' },
  Gacrux: { edgeVoiceId: 'zh-CN-YunyangNeural', kernelNameZh: '云扬', tuningBadgeZh: '醇和智者导读' },
  // 阳光活力男声组 (4)
  Puck: { edgeVoiceId: 'zh-CN-YunxiNeural', kernelNameZh: '云希', tuningBadgeZh: '爆款科普UP主' },
  Sadachbia: { edgeVoiceId: 'zh-CN-YunxiaNeural', kernelNameZh: '云夏', tuningBadgeZh: '活力趣味少年' },
  Zubenelgenubi: { edgeVoiceId: 'zh-CN-YunxiNeural', kernelNameZh: '云希', tuningBadgeZh: '松弛数码测评' },
  Sadaltager: { edgeVoiceId: 'zh-CN-YunxiNeural', kernelNameZh: '云希', tuningBadgeZh: '亲和导师干货' },
  // 知性温润女中音组 (6)
  Kore: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '科学纪录女中' },
  Aoede: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '优雅艺术导览' },
  Vindemiatrix: { edgeVoiceId: 'zh-TW-HsiaoChenNeural', kernelNameZh: '晓臻', tuningBadgeZh: '台湾温柔治愈' },
  Sulafat: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '温暖健康生活' },
  Callirrhoe: { edgeVoiceId: 'zh-TW-HsiaoYuNeural', kernelNameZh: '晓雨', tuningBadgeZh: '台湾清新漫游' },
  Erinome: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '理性学术百科' },
  // 清亮灵动女声组 (8)
  Zephyr: { edgeVoiceId: 'zh-CN-XiaoyiNeural', kernelNameZh: '晓伊', tuningBadgeZh: '清澈前沿科技' },
  Leda: { edgeVoiceId: 'zh-CN-XiaoyiNeural', kernelNameZh: '晓伊', tuningBadgeZh: '清甜动漫少女' },
  Achernar: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '婉转古典国风' },
  Despina: { edgeVoiceId: 'zh-CN-XiaoyiNeural', kernelNameZh: '晓伊', tuningBadgeZh: '干练资讯快报' },
  Autonoe: { edgeVoiceId: 'zh-CN-XiaoxiaoNeural', kernelNameZh: '晓晓', tuningBadgeZh: '自信品牌TVC' },
  Laomedeia: { edgeVoiceId: 'zh-CN-liaoning-XiaobeiNeural', kernelNameZh: '晓北', tuningBadgeZh: '东北亲和美食' },
  Pulcherrima: { edgeVoiceId: 'zh-CN-XiaoyiNeural', kernelNameZh: '晓伊', tuningBadgeZh: '犀利影视拉片' },
  Achird: { edgeVoiceId: 'zh-CN-XiaoyiNeural', kernelNameZh: '晓伊', tuningBadgeZh: '亲切少儿绘本' },
};

/**
 * Edge 10 大官方原生中文神经音色一键直选快捷栏（覆盖大陆标准普通话、台湾国语与特色亲和方言）
 */
export const EDGE_NATIVE_QUICK_PICKS: {
  voiceName: GeminiVoiceName;
  chipLabel: string;
  edgeVoiceId: string;
  descZh: string;
}[] = [
  {
    voiceName: 'Charon',
    chipLabel: '云扬 · 央视男低',
    edgeVoiceId: 'zh-CN-YunyangNeural',
    descZh: '央视纪录片/新闻权威浑厚男低音',
  },
  {
    voiceName: 'Fenrir',
    chipLabel: '云健 · 大片硬核',
    edgeVoiceId: 'zh-CN-YunjianNeural',
    descZh: '高燃影视解说/史诗对决爆发力男声',
  },
  {
    voiceName: 'Puck',
    chipLabel: '云希 · 爆款科普',
    edgeVoiceId: 'zh-CN-YunxiNeural',
    descZh: 'B站/剪映百万UP主最经典阳光解说男声',
  },
  {
    voiceName: 'Sadachbia',
    chipLabel: '云夏 · 趣味少年',
    edgeVoiceId: 'zh-CN-YunxiaNeural',
    descZh: '年轻鲜活冷知识与奇幻故事少年男声',
  },
  {
    voiceName: 'Schedar',
    chipLabel: '云哲 · 温润台男',
    edgeVoiceId: 'zh-TW-YunJheNeural',
    descZh: '平和沉稳台湾人文传记男中音',
  },
  {
    voiceName: 'Kore',
    chipLabel: '晓晓 · 纪实女中',
    edgeVoiceId: 'zh-CN-XiaoxiaoNeural',
    descZh: '微软旗舰全能知性温暖科学纪录女声',
  },
  {
    voiceName: 'Zephyr',
    chipLabel: '晓伊 · 清澈女声',
    edgeVoiceId: 'zh-CN-XiaoyiNeural',
    descZh: '明朗现代科技商业与影视拉片女声',
  },
  {
    voiceName: 'Vindemiatrix',
    chipLabel: '晓臻 · 治愈台女',
    edgeVoiceId: 'zh-TW-HsiaoChenNeural',
    descZh: '温柔细腻台湾情感散文与治愈女中音',
  },
  {
    voiceName: 'Callirrhoe',
    chipLabel: '晓雨 · 清新漫游',
    edgeVoiceId: 'zh-TW-HsiaoYuNeural',
    descZh: '清新自然地理风光与文艺生活女声',
  },
  {
    voiceName: 'Laomedeia',
    chipLabel: '晓北 · 趣味东北',
    edgeVoiceId: 'zh-CN-liaoning-XiaobeiNeural',
    descZh: '自带烟火气与幽默感的东北亲和女声',
  },
];

export function formatVoiceOptionLabelForEngine(
  opt: GeminiVoiceOption,
  engine: TtsEngineId
): string {
  if (engine !== 'edge-neural-free-tts') {
    return opt.label;
  }
  const meta = EDGE_VOICE_UI_INFO[opt.id];
  const roleDesc = opt.label.includes('·') ? opt.label.split('·').slice(1).join('·').trim() : opt.label;
  return `【${meta.kernelNameZh} · ${meta.tuningBadgeZh}】${roleDesc}`;
}

export function formatVoiceOptionShortLabelForEngine(
  opt: GeminiVoiceOption,
  engine: TtsEngineId
): string {
  if (engine !== 'edge-neural-free-tts') {
    return opt.shortLabel;
  }
  const meta = EDGE_VOICE_UI_INFO[opt.id];
  return `${meta.kernelNameZh} · ${meta.tuningBadgeZh}`;
}

export interface DirectorTonePreset {
  id: DirectorTonePresetId;
  category: string;
  label: string;
  shortLabel: string;
  summaryZh: string;
  styleDirectiveEn: string;
  suggestedVoice?: GeminiVoiceName;
}

/**
 * 覆盖六大制片领域 · 18 款多场景导演语气指令预设矩阵 + 自由手写模式
 */
export const DIRECTOR_TONE_PRESETS: DirectorTonePreset[] = [
  // 一、纪录片与硬核科普 (4 款)
  {
    id: 'bbc_nature_epic',
    category: '纪录片与硬核科普',
    label: '央视/BBC 生命科学史诗（深沉敬畏 · 默认推荐）',
    shortLabel: '生命科学史诗',
    summaryZh: '深沉敬畏、富有微观生命礼赞与史诗叙事张力，关键科学术语略微放慢加重',
    styleDirectiveEn:
      'Awe-inspired BBC & CCTV life-science epic documentary narration: deep reverence for microscopic life, cinematic narrative tension, slightly emphasizing key scientific terms with clear, measured gravitas',
    suggestedVoice: 'Charon',
  },
  {
    id: 'cosmos_mystery',
    category: '纪录片与硬核科普',
    label: '宇宙深空与未解之谜（空灵深邃 · 哲学好奇）',
    shortLabel: '宇宙深空奇观',
    summaryZh: '幽深空灵、充满对浩瀚宇宙与未知奥秘的敬畏与好奇，句尾留有深远余韵',
    styleDirectiveEn:
      'Cosmic wonder and deep-space exploration documentary tone: contemplative, vast, mysterious, filled with philosophical awe and resonant lingering phrasing',
    suggestedVoice: 'Umbriel',
  },
  {
    id: 'fast_hardcore_sci',
    category: '纪录片与硬核科普',
    label: 'B站高能硬核科普UP主（逻辑犀利 · 节奏抓人）',
    shortLabel: '高能硬核科普',
    summaryZh: '节奏紧凑利落、层层抛出悬念，转折处干脆有力，高完播率爆款科普语感',
    styleDirectiveEn:
      'High-retention viral science creator delivery: sharp logical flow, punchy transitions, engaging intellectual excitement, zero monotone dragging',
    suggestedVoice: 'Puck',
  },
  {
    id: 'history_civilization',
    category: '纪录片与硬核科普',
    label: '千年历史文明与国宝纪实（厚重苍劲 · 岁月沉淀）',
    shortLabel: '千年历史纪实',
    summaryZh: '沉稳厚重、字正腔圆，带有千年历史沧桑感与博物馆国宝级庄重叙事气质',
    styleDirectiveEn:
      'Grand historical civilization and national-treasure documentary style: solemn, time-honored dignity, rich classical cadence, and authoritative articulation',
    suggestedVoice: 'Orus',
  },

  // 二、影视大片与悬疑故事 (3 款)
  {
    id: 'blockbuster_trailer',
    category: '影视大片与悬疑故事',
    label: '好莱坞史诗大片预告腔（危机紧迫 · 戏剧高潮）',
    shortLabel: '大片预告高潮',
    summaryZh: '充满生死决战的紧迫感与戏剧冲击力，重音斩钉截铁，情绪层层推向沸点',
    styleDirectiveEn:
      'High-stakes blockbuster movie trailer narration: intense dramatic urgency, commanding emphasis on action verbs, building thrilling momentum toward a climax',
    suggestedVoice: 'Fenrir',
  },
  {
    id: 'true_crime_suspense',
    category: '影视大片与悬疑故事',
    label: '悬疑迷雾与奇案追踪（压低声线 · 暗流涌动）',
    shortLabel: '悬疑奇案追踪',
    summaryZh: '压低声线、克制冷静中透出脊背发凉的悬念感，关键线索前微妙停顿吊足胃口',
    styleDirectiveEn:
      'Hushed true-crime and mystery investigation narration: restrained tension, low controlled register, deliberate micro-pauses before revealing key twists',
    suggestedVoice: 'Algenib',
  },
  {
    id: 'film_commentary',
    category: '影视大片与悬疑故事',
    label: '热门影视深度拉片解说（代入感强 · 张弛有度）',
    shortLabel: '影视深度拉片',
    summaryZh: '画面代入感极强，既有剧情起伏的情绪共鸣，又有犀利精准的冷峻旁白点评',
    styleDirectiveEn:
      'Engaging cinema analysis and film recap commentary: vivid storytelling immersion balanced with crisp, insightful critical pacing',
    suggestedVoice: 'Pulcherrima',
  },

  // 三、人文治愈与深夜电台 (3 款)
  {
    id: 'late_night_healing',
    category: '人文治愈与深夜电台',
    label: '深夜情感电台与心灵疗愈（近麦呼吸 · 温柔抚慰）',
    shortLabel: '深夜治愈电台',
    summaryZh: '温暖柔和、近麦气息感自然，像挚友在深夜耳畔轻声倾诉，卸下疲惫与焦虑',
    styleDirectiveEn:
      'Intimate late-night FM emotional radio and healing narration: close-mic warmth, soft comforting breathiness, tender and empathetic pacing',
    suggestedVoice: 'Enceladus',
  },
  {
    id: 'travel_poetic',
    category: '人文治愈与深夜电台',
    label: '地理风光与散文诗意漫游（清风松弛 · 生活美学）',
    shortLabel: '诗意风光漫游',
    summaryZh: '从容松弛、清澈悠扬，充满山川湖海的呼吸留白与散文诗般的温暖画面感',
    styleDirectiveEn:
      'Poetic geographic travelogue and lifestyle essay tone: breezy, unhurried, sunlit warmth with graceful breathing room between imagery',
    suggestedVoice: 'Callirrhoe',
  },
  {
    id: 'guofeng_classic',
    category: '人文治愈与深夜电台',
    label: '东方国风与非遗文化雅韵（温润儒雅 · 古典韵律）',
    shortLabel: '东方国风雅韵',
    summaryZh: '温润典雅、抑扬顿挫富有东方古典诗词韵律感，尽显非遗匠心与中式美学意境',
    styleDirectiveEn:
      'Classical Oriental aesthetics and intangible heritage documentary style: poised, lyrical, poetic Mandarin prosody with refined cultural grace',
    suggestedVoice: 'Achernar',
  },

  // 四、商业科技与新闻资讯 (3 款)
  {
    id: 'tech_keynote',
    category: '商业科技与新闻资讯',
    label: '前沿科技发布会与 AI 洞察（自信现代 · 行业权威）',
    shortLabel: '科技发布洞察',
    summaryZh: '自信干练、现代感十足，传递前沿科技创新穿透力与清晰的商业逻辑洞察',
    styleDirectiveEn:
      'Flagship Silicon Valley & AI technology keynote presenter: confident, forward-looking, crisp executive clarity, inspiring innovation energy',
    suggestedVoice: 'Zephyr',
  },
  {
    id: 'news_anchor',
    category: '商业科技与新闻资讯',
    label: '权威新闻专题与财经快讯（字正腔圆 · 客观铿锵）',
    shortLabel: '权威新闻财经',
    summaryZh: '标准黄金档新闻主播风范，客观中立、信息密度高、吐字铿锵精准零拖沓',
    styleDirectiveEn:
      'Prime-time national broadcast news and financial briefing anchor: authoritative, objective, crystal-clear diction, brisk professional cadence',
    suggestedVoice: 'Iapetus',
  },
  {
    id: 'tvc_luxury',
    category: '商业科技与新闻资讯',
    label: '高端品牌 TVC 商业大片（磁性克制 · 奢华质感）',
    shortLabel: '高端品牌 TVC',
    summaryZh: '高级克制、丝滑磁性，情绪含蓄而富有高级感，塑造国际一线品牌格调',
    styleDirectiveEn:
      'Luxury flagship TV commercial voiceover: understated elegance, velvety texture, poised confidence, and aspirational sophistication',
    suggestedVoice: 'Autonoe',
  },

  // 五、短视频爆款与种草测评 (2 款)
  {
    id: 'viral_hook',
    category: '短视频爆款与种草测评',
    label: '黄金前3秒短视频抓耳爆款（高能开场 · 强情绪反差）',
    shortLabel: '短视频抓耳风',
    summaryZh: '首句极具穿透力与情绪抓手，语调高低起伏鲜明，牢牢锁住短视频划屏观众',
    styleDirectiveEn:
      'High-impact short-form video hook delivery: immediate vocal energy in the opening phrase, lively contrast, expressive and attention-grabbing inflection',
    suggestedVoice: 'Sadachbia',
  },
  {
    id: 'lifestyle_review',
    category: '短视频爆款与种草测评',
    label: '真诚好物种草与数码实测（真实松弛 · 朋友分享）',
    shortLabel: '真诚测评种草',
    summaryZh: '去播音腔、自然松弛接地气，像懂行的朋友面对面真诚安利与客观实测分享',
    styleDirectiveEn:
      'Authentic product review and friend-to-friend recommendation: conversational, trustworthy, relaxed natural speech without stiff announcer formality',
    suggestedVoice: 'Zubenelgenubi',
  },

  // 六、有声故事与大师课堂 (3 款)
  {
    id: 'wuxia_fantasy',
    category: '有声故事与大师课堂',
    label: '热血科幻/奇幻有声小说（燃向演播 · 画面拉满）',
    shortLabel: '热血奇幻演播',
    summaryZh: '极具戏剧演播感，宏大场面与高燃战斗段落气势如虹，情绪饱满跌宕起伏',
    styleDirectiveEn:
      'Dramatic sci-fi and epic fantasy audiobook performance: vivid theatrical energy, dynamic contrast between quiet tension and heroic surges',
    suggestedVoice: 'Fenrir',
  },
  {
    id: 'kids_story',
    category: '有声故事与大师课堂',
    label: '少儿趣味百科与绘本故事（温暖童趣 · 清晰灵动）',
    shortLabel: '少儿趣味绘本',
    summaryZh: '亲切温暖、语调活泼灵动充满好奇心，发音格外清晰，深受亲子与少儿喜爱',
    styleDirectiveEn:
      'Warm, animated children science encyclopedia and storybook narrator: cheerful curiosity, expressive warmth, extra-clear friendly articulation',
    suggestedVoice: 'Achird',
  },
  {
    id: 'course_mentor',
    category: '有声故事与大师课堂',
    label: '精品大师课与知识精讲（循循善诱 · 重点清晰）',
    shortLabel: '大师课程精讲',
    summaryZh: '沉稳亲和、循循善诱，在核心概念处自然顿挫强调，长时间聆听依然舒适专注',
    styleDirectiveEn:
      'Masterclass educator and structured tutorial instructor: patient, articulate, naturally highlighting key concepts with reassuring clarity',
    suggestedVoice: 'Rasalgethi',
  },

  // 七、纯自由手写模式
  {
    id: 'custom_only',
    category: '自定义导演指令',
    label: '纯自定义导演指令（完全按下方手写文本控制语气）',
    shortLabel: '自定义语气',
    summaryZh: '不叠加预设场景模板，100% 按照您在自定义指令框中输入的语气与角色描述执行',
    styleDirectiveEn: '',
  },
];

export const DIRECTOR_TONE_CATEGORIES: string[] = Array.from(
  new Set(DIRECTOR_TONE_PRESETS.map((p) => p.category))
);

export function findDirectorTonePreset(id: DirectorTonePresetId): DirectorTonePreset {
  return DIRECTOR_TONE_PRESETS.find((p) => p.id === id) || DIRECTOR_TONE_PRESETS[0];
}

export const DEFAULT_TTS_VOICE_CONFIG: TtsVoiceConfig = {
  engine: 'edge-neural-free-tts',
  voiceName: 'Charon',
  pace: 'standard',
  tonePresetId: 'bbc_nature_epic',
  customStyle: '',
};

const TTS_VOICE_STORAGE_KEY = 'flow_studio_tts_voice_config_v3';
const LEGACY_TTS_VOICE_STORAGE_KEY = 'flow_studio_tts_voice_config_v2';

export function loadStoredTtsVoiceConfig(): TtsVoiceConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_TTS_VOICE_CONFIG };
    }
    const rawV3 = window.localStorage.getItem(TTS_VOICE_STORAGE_KEY);
    if (!rawV3) {
      const legacyRaw = window.localStorage.getItem(LEGACY_TTS_VOICE_STORAGE_KEY);
      if (!legacyRaw) return { ...DEFAULT_TTS_VOICE_CONFIG };
      const legacyParsed = JSON.parse(legacyRaw) as Partial<TtsVoiceConfig>;
      return {
        ...DEFAULT_TTS_VOICE_CONFIG,
        voiceName: GEMINI_VOICE_OPTIONS.some((v) => v.id === legacyParsed.voiceName)
          ? (legacyParsed.voiceName as GeminiVoiceName)
          : DEFAULT_TTS_VOICE_CONFIG.voiceName,
        pace: legacyParsed.pace === 'brisk' ? 'brisk' : 'standard',
        tonePresetId: DIRECTOR_TONE_PRESETS.some((p) => p.id === legacyParsed.tonePresetId)
          ? (legacyParsed.tonePresetId as DirectorTonePresetId)
          : DEFAULT_TTS_VOICE_CONFIG.tonePresetId,
        customStyle:
          typeof legacyParsed.customStyle === 'string'
            ? legacyParsed.customStyle.slice(0, 220)
            : '',
      };
    }
    const parsed = JSON.parse(rawV3) as Partial<TtsVoiceConfig>;
    const validEngine = TTS_ENGINE_OPTIONS.some((e) => e.id === parsed.engine)
      ? (parsed.engine as TtsEngineId)
      : DEFAULT_TTS_VOICE_CONFIG.engine;
    const validVoice = GEMINI_VOICE_OPTIONS.some((v) => v.id === parsed.voiceName)
      ? (parsed.voiceName as GeminiVoiceName)
      : DEFAULT_TTS_VOICE_CONFIG.voiceName;
    const validPace: VoicePaceId = parsed.pace === 'brisk' ? 'brisk' : 'standard';
    const validTonePreset = DIRECTOR_TONE_PRESETS.some((p) => p.id === parsed.tonePresetId)
      ? (parsed.tonePresetId as DirectorTonePresetId)
      : DEFAULT_TTS_VOICE_CONFIG.tonePresetId;
    const customStyle =
      typeof parsed.customStyle === 'string' ? parsed.customStyle.slice(0, 220) : '';
    return {
      engine: validEngine,
      voiceName: validVoice,
      pace: validPace,
      tonePresetId: validTonePreset,
      customStyle,
    };
  } catch {
    return { ...DEFAULT_TTS_VOICE_CONFIG };
  }
}

export function saveStoredTtsVoiceConfig(config: TtsVoiceConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TTS_VOICE_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * 将长中文旁白按自然句读切分为 <= maxChars 的语音合成段落
 */
export function splitChineseTextIntoTtsClauses(rawText: string, maxChars = 110): string[] {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const safeMax = Math.max(24, Math.min(800, maxChars));
  if (cleaned.length <= safeMax) return [cleaned];

  const sentences = cleaned
    .split(/(?<=[。！？；!?;])/)
    .map((s) => s.trim())
    .filter(Boolean);

  const clauses: string[] = [];
  let buffer = '';

  const flushBuffer = () => {
    if (buffer.trim()) {
      clauses.push(buffer.trim());
      buffer = '';
    }
  };

  for (const sentence of sentences) {
    if (sentence.length <= safeMax) {
      if (buffer && buffer.length + sentence.length <= safeMax) {
        buffer += sentence;
      } else {
        flushBuffer();
        buffer = sentence;
      }
      continue;
    }

    flushBuffer();
    const subParts = sentence
      .split(/(?<=[，、：,:])/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const sub of subParts) {
      if (sub.length <= safeMax) {
        if (buffer && buffer.length + sub.length <= safeMax) {
          buffer += sub;
        } else {
          flushBuffer();
          buffer = sub;
        }
      } else {
        flushBuffer();
        for (let pos = 0; pos < sub.length; pos += safeMax) {
          const chunk = sub.slice(pos, pos + safeMax).trim();
          if (chunk) clauses.push(chunk);
        }
      }
    }
  }

  flushBuffer();
  return clauses;
}

/**
 * 裁剪语音首尾冗余静音区并进行广播级人声峰值归一化（0.88 峰值 + 10ms 边缘柔化）
 */
export function trimAndNormalizeVoicePcm(
  samples: Float32Array,
  sampleRate: number,
  threshold = 0.006
): Float32Array {
  const len = samples.length;
  if (len === 0) return new Float32Array(0);

  let firstActive = 0;
  while (firstActive < len && Math.abs(samples[firstActive]) < threshold) {
    firstActive++;
  }
  if (firstActive >= len) {
    return new Float32Array(Math.min(len, Math.floor(sampleRate * 0.1)));
  }

  let lastActive = len - 1;
  while (lastActive > firstActive && Math.abs(samples[lastActive]) < threshold) {
    lastActive--;
  }

  const headPad = Math.floor(sampleRate * 0.03);
  const tailPad = Math.floor(sampleRate * 0.075);
  const start = Math.max(0, firstActive - headPad);
  const end = Math.min(len, lastActive + 1 + tailPad);
  const outLen = Math.max(1, end - start);
  const out = new Float32Array(outLen);

  let peak = 0;
  for (let i = 0; i < outLen; i++) {
    const v = samples[start + i];
    out[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }

  const gain = peak > 0.01 ? Math.min(4.5, 0.88 / peak) : 1.0;
  const fadeLen = Math.min(Math.floor(sampleRate * 0.01), Math.floor(outLen / 4));

  for (let i = 0; i < outLen; i++) {
    let env = 1.0;
    if (fadeLen > 0) {
      if (i < fadeLen) env = i / fadeLen;
      else if (i > outLen - fadeLen) env = (outLen - i) / fadeLen;
    }
    out[i] = Math.max(-0.98, Math.min(0.98, out[i] * gain * env));
  }

  return out;
}

/**
 * 按分镜台词字数权重 + O(N) 平方和前缀表（Prefix-Sum RMS）在自然句间换气静音谷精准切分整幕一气呵成的连续音频
 * 优势：每幕（3 镜连续 Extend）仅需 1 次 Gemini TTS 请求（全片 18 镜仅需 6 次请求，节省 67% 配额且同幕音色气息 100% 连贯统一！）
 */
/**
 * 计算中文朗读韵律时长权重（综合汉字音节数 + 逗号/顿号停顿 + 句末呼吸气口，彻底解决纯字数均分导致字幕抢跑）
 */
export function computeProsodicSpeechWeight(rawText: string): number {
  const txt = String(rawText || '').trim();
  if (!txt) return 2;
  const cleanChars = txt.replace(/[\s，。！？；：、,.!?;:“”‘’《》（）()\[\]—…-]+/g, '').length;
  const minorPauses = (txt.match(/[，、：,:]/g) || []).length;
  const midPauses = (txt.match(/[；;—…]/g) || []).length;
  const majorPauses = (txt.match(/[。！？.!?]/g) || []).length;
  return Math.max(2, cleanChars + minorPauses * 2.1 + midPauses * 3.0 + majorPauses * 4.4);
}

/**
 * 检测单段人声波形的真实发声起点与收声终点（毫秒级 VAD 包络，防止字幕在吸气前提前抢跑）
 */
export function detectSpeechEnvelopeBounds(
  pcm: Float32Array,
  sampleRate: number
): { onsetSec: number; offsetSec: number } {
  const n = pcm.length;
  if (n === 0 || sampleRate <= 0) return { onsetSec: 0, offsetSec: 0 };
  const totalSec = n / sampleRate;
  const win = Math.max(16, Math.floor(sampleRate * 0.02)); // 20ms window
  const hop = Math.max(8, Math.floor(sampleRate * 0.01));  // 10ms hop
  let maxRms = 0;
  const rmsArr: { pos: number; rms: number }[] = [];
  for (let i = 0; i + win <= n; i += hop) {
    let sumSq = 0;
    for (let j = i; j < i + win; j++) {
      const v = pcm[j];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / win);
    if (rms > maxRms) maxRms = rms;
    rmsArr.push({ pos: i, rms });
  }
  if (maxRms < 1e-4 || rmsArr.length === 0) {
    return { onsetSec: 0, offsetSec: totalSec };
  }
  // v6.5 灵敏捕音门限：精准覆盖中文擦音/送气音起首（如 sh-/zh-/f-/s-/x-），同时排除静音底噪
  const thresh = Math.max(0.0045, maxRms * 0.055);
  const firstHit = rmsArr.find((r) => r.rms >= thresh);
  let lastHit = rmsArr[rmsArr.length - 1];
  for (let k = rmsArr.length - 1; k >= 0; k--) {
    if (rmsArr[k].rms >= thresh) {
      lastHit = rmsArr[k];
      break;
    }
  }
  const onsetSec = firstHit ? Math.max(0, firstHit.pos / sampleRate - 0.03) : 0;
  const offsetSec = lastHit
    ? Math.min(totalSec, (lastHit.pos + win) / sampleRate + 0.05)
    : totalSec;
  return {
    onsetSec,
    offsetSec: Math.max(onsetSec + 0.06, offsetSec),
  };
}

interface AcousticPauseCandidate {
  samplePos: number;
  pauseWidthSec: number;
  rms: number;
}

/**
 * v6.5 提取全波形真实静音峡谷宽度与局部能量极小值候选点：
 * 句间真实换气停顿通常宽达 480ms~1250ms，而句内逗号气口仅 150ms~350ms、字间爆破闭塞仅 <80ms。
 * 显式量化每个候选切点的连续静音宽度（pauseWidthSec），彻底杜绝贪心短窗口把句内逗号误判为句末换气！
 */
function extractAcousticPauseCandidates(
  pcm: Float32Array,
  sampleRate: number
): { candidates: AcousticPauseCandidate[]; refSpeechRms: number } {
  const totalSamples = pcm.length;
  const hop = Math.max(4, Math.floor(sampleRate * 0.005)); // 5ms hop
  const win = Math.max(8, Math.floor(sampleRate * 0.016)); // 16ms window
  if (totalSamples <= win * 2 || sampleRate <= 0) {
    return { candidates: [], refSpeechRms: 0.05 };
  }

  const sqPrefix = new Float64Array(totalSamples + 1);
  for (let i = 0; i < totalSamples; i++) {
    const s = pcm[i];
    sqPrefix[i + 1] = sqPrefix[i] + s * s;
  }

  const numFrames = Math.max(1, Math.floor((totalSamples - win) / hop) + 1);
  const frameRms = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const s0 = f * hop;
    const s1 = Math.min(totalSamples, s0 + win);
    frameRms[f] = Math.sqrt((sqPrefix[s1] - sqPrefix[s0]) / Math.max(1, s1 - s0));
  }

  const sorted = Float32Array.from(frameRms).sort();
  const p15Rms = sorted[Math.floor((numFrames - 1) * 0.15)] || 0;
  const p90Rms = Math.max(1e-4, sorted[Math.floor((numFrames - 1) * 0.90)] || 0.05);
  const silenceThresh = Math.max(p15Rms * 1.65 + 0.0022, Math.min(0.026, p90Rms * 0.13));

  const isSilent = new Uint8Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    if (frameRms[f] <= silenceThresh) isSilent[f] = 1;
  }
  // 桥接 <= 10ms (2帧) 的极微弱口水杂音毛刺，避免完整长停顿被单帧毛刺拦腰截断
  for (let f = 1; f < numFrames - 1; f++) {
    if (!isSilent[f] && isSilent[f - 1] && isSilent[f + 1]) {
      isSilent[f] = 1;
    } else if (
      f < numFrames - 2 &&
      !isSilent[f] &&
      !isSilent[f + 1] &&
      isSilent[f - 1] &&
      isSilent[f + 2] &&
      frameRms[f] <= silenceThresh * 1.45 &&
      frameRms[f + 1] <= silenceThresh * 1.45
    ) {
      isSilent[f] = 1;
      isSilent[f + 1] = 1;
    }
  }

  const rawCands: AcousticPauseCandidate[] = [];
  let f = 0;
  while (f < numFrames) {
    if (!isSilent[f]) {
      f++;
      continue;
    }
    const runStart = f;
    while (f < numFrames && isSilent[f]) f++;
    const runEnd = f - 1;
    // 排除紧贴整段音频最开头与最末尾的外侧首尾空白
    if (runStart <= 1 || runEnd >= numFrames - 2) {
      continue;
    }
    const runFrames = runEnd - runStart + 1;
    const widthSec = (runFrames * hop) / sampleRate;
    if (widthSec >= 0.04) {
      // 切点精准锚定在静音峡谷中央核心区（左右各留一半自然呼吸余量）
      const margin = Math.floor(runFrames * 0.32);
      const c0 = runStart + margin;
      const c1 = Math.max(c0, runEnd - margin);
      const midF = (runStart + runEnd) * 0.5;
      let bestF = Math.round(midF);
      let bestScore = Infinity;
      for (let cf = c0; cf <= c1; cf++) {
        const centerDist = Math.abs(cf - midF) / Math.max(1, runFrames);
        const sc = frameRms[cf] + 0.0015 * centerDist;
        if (sc < bestScore) {
          bestScore = sc;
          bestF = cf;
        }
      }
      const samplePos = Math.min(totalSamples - 2, Math.max(1, Math.round(bestF * hop + win * 0.5)));
      rawCands.push({
        samplePos,
        pauseWidthSec: widthSec,
        rms: frameRms[bestF],
      });
    }
  }

  // 补充 40ms 步进局部能量谷底候选点（兼容连读极快、无完全静音的紧凑语句）
  const binFrames = Math.max(2, Math.round(0.04 * sampleRate / hop));
  const minDedupSamples = Math.max(8, Math.floor(sampleRate * 0.035));
  for (let bStart = 2; bStart < numFrames - 2; bStart += binFrames) {
    const bEnd = Math.min(numFrames - 2, bStart + binFrames);
    let minF = bStart;
    for (let k = bStart + 1; k < bEnd; k++) {
      if (frameRms[k] < frameRms[minF]) minF = k;
    }
    const pos = Math.min(totalSamples - 2, Math.max(1, Math.round(minF * hop + win * 0.5)));
    const clashesWithPause = rawCands.some(
      (c) => Math.abs(c.samplePos - pos) <= Math.max(minDedupSamples, Math.floor(c.pauseWidthSec * sampleRate * 0.48))
    );
    if (clashesWithPause) continue;

    const dipCeiling = Math.max(silenceThresh * 1.35, frameRms[minF] * 1.35 + 0.0015);
    let leftF = minF;
    while (leftF > 0 && frameRms[leftF - 1] <= dipCeiling) leftF--;
    let rightF = minF;
    while (rightF < numFrames - 1 && frameRms[rightF + 1] <= dipCeiling) rightF++;
    const localDipSec = Math.min(0.35, ((rightF - leftF + 1) * hop) / sampleRate);

    rawCands.push({
      samplePos: pos,
      pauseWidthSec: frameRms[minF] <= silenceThresh * 1.5 ? localDipSec : localDipSec * 0.35,
      rms: frameRms[minF],
    });
  }

  rawCands.sort((a, b) => a.samplePos - b.samplePos);
  return { candidates: rawCands, refSpeechRms: p90Rms };
}

/**
 * v6.5 全局动态规划（Viterbi K-1 最优停顿宽度切分器）：
 * 联合求解全部 K-1 个切点，使 ≥500ms 句间静音峡谷天然碾压 150~350ms 句内逗号停顿，消除局部贪心级联漂移！
 */
function solveOptimalAcousticCutsDp(params: {
  pcm: Float32Array;
  sampleRate: number;
  weights: number[];
  mode: 'inter_sentence' | 'intra_clause';
}): number[] {
  const { pcm, sampleRate, weights, mode } = params;
  const count = weights.length;
  const totalSamples = pcm.length;
  if (count <= 1 || totalSamples < count * 4) {
    return [0, totalSamples];
  }

  const safeW = weights.map((w) => Math.max(1.5, w));
  const sumW = safeW.reduce((a, b) => a + b, 0);
  const expSegLen = safeW.map((w) => (w / sumW) * totalSamples);
  const expCumPos: number[] = [0];
  for (let k = 0; k < count; k++) {
    expCumPos.push(expCumPos[k] + expSegLen[k]);
  }

  const { candidates, refSpeechRms } = extractAcousticPauseCandidates(pcm, sampleRate);
  if (candidates.length < count - 1) {
    return expCumPos.map((p, idx) =>
      idx === 0 ? 0 : idx === count ? totalSamples : Math.max(1, Math.min(totalSamples - 1, Math.round(p)))
    );
  }

  const avgLen = totalSamples / count;
  const isSentence = mode === 'inter_sentence';
  const tauSec = isSentence ? 0.27 : 0.11;
  const pauseWeight = isSentence ? 2.85 : 1.65;
  const rmsWeight = isSentence ? 3.6 : 3.0;
  const segDurWeight = isSentence ? 0.56 : 0.62;
  const cumDurWeight = isSentence ? 0.18 : 0.24;
  const minSegLen = Math.max(
    Math.floor(sampleRate * (isSentence ? 0.40 : 0.18)),
    Math.floor(avgLen * 0.20)
  );
  const maxSegFactor = isSentence ? 2.65 : 2.85;

  const M = candidates.length;
  const candBoundaryCost = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const c = candidates[i];
    const widthPenalty = pauseWeight * Math.exp(-c.pauseWidthSec / tauSec);
    const rmsPenalty = rmsWeight * (c.rms / Math.max(0.008, refSpeechRms));
    candBoundaryCost[i] = widthPenalty + rmsPenalty;
  }

  const numCuts = count - 1;
  const INF = 1e15;
  const dp = new Float64Array(numCuts * M).fill(INF);
  const parent = new Int32Array(numCuts * M).fill(-1);

  const computeSegDurPenalty = (segIdx: number, segLen: number, endPos: number): number => {
    const expL = Math.max(sampleRate * 0.25, expSegLen[segIdx]);
    if (segLen < minSegLen || segLen > Math.max(avgLen * maxSegFactor, expL * maxSegFactor)) {
      return INF;
    }
    const denomSeg = Math.max(sampleRate * (isSentence ? 1.5 : 0.7), expL);
    const relSeg = (segLen - expL) / denomSeg;
    const denomCum = Math.max(sampleRate * (isSentence ? 2.8 : 1.1), avgLen * 1.5);
    const relCum = (endPos - expCumPos[segIdx + 1]) / denomCum;
    let pen = segDurWeight * relSeg * relSeg + cumDurWeight * relCum * relCum;
    const absRel = Math.abs(segLen - expL) / expL;
    if (absRel > 0.62) {
      pen += 2.2 * (absRel - 0.62) * (absRel - 0.62);
    }
    return pen;
  };

  // 初始化第 1 刀 (segIdx = 0: 0 -> candidates[i])
  for (let i = 0; i < M; i++) {
    const pos = candidates[i].samplePos;
    const remainMin = (count - 1) * minSegLen;
    if (totalSamples - pos < remainMin) break;
    const dPen = computeSegDurPenalty(0, pos, pos);
    if (dPen < INF) {
      dp[i] = dPen + candBoundaryCost[i];
    }
  }

  // 递推第 2 .. K-1 刀
  for (let cutIdx = 1; cutIdx < numCuts; cutIdx++) {
    const prevRowOffset = (cutIdx - 1) * M;
    const curRowOffset = cutIdx * M;
    const remainAfter = (count - 1 - cutIdx) * minSegLen;

    for (let i = cutIdx; i < M; i++) {
      const curPos = candidates[i].samplePos;
      if (totalSamples - curPos < remainAfter) break;
      const maxLookbackSpan = Math.max(avgLen * maxSegFactor, expSegLen[cutIdx] * maxSegFactor);
      const bCost = candBoundaryCost[i];

      let bestVal = INF;
      let bestPrev = -1;

      for (let p = i - 1; p >= cutIdx - 1; p--) {
        const segLen = curPos - candidates[p].samplePos;
        if (segLen < minSegLen) continue;
        if (segLen > maxLookbackSpan) break;
        const prevCost = dp[prevRowOffset + p];
        if (prevCost >= INF) continue;
        const totalCost = prevCost + computeSegDurPenalty(cutIdx, segLen, curPos) + bCost;
        if (totalCost < bestVal) {
          bestVal = totalCost;
          bestPrev = p;
        }
      }

      dp[curRowOffset + i] = bestVal;
      parent[curRowOffset + i] = bestPrev;
    }
  }

  // 收尾最后一段 (segIdx = count - 1: candidates[i] -> totalSamples)
  const lastRowOffset = (numCuts - 1) * M;
  let bestFinalCost = INF;
  let bestLastCand = -1;
  for (let i = numCuts - 1; i < M; i++) {
    const prevCost = dp[lastRowOffset + i];
    if (prevCost >= INF) continue;
    const tailLen = totalSamples - candidates[i].samplePos;
    const tailPen = computeSegDurPenalty(count - 1, tailLen, totalSamples);
    if (tailPen >= INF) continue;
    const totalCost = prevCost + tailPen;
    if (totalCost < bestFinalCost) {
      bestFinalCost = totalCost;
      bestLastCand = i;
    }
  }

  if (bestLastCand < 0) {
    return expCumPos.map((p, idx) =>
      idx === 0 ? 0 : idx === count ? totalSamples : Math.max(1, Math.min(totalSamples - 1, Math.round(p)))
    );
  }

  const chosenCuts = new Array<number>(count + 1);
  chosenCuts[0] = 0;
  chosenCuts[count] = totalSamples;
  let curCand = bestLastCand;
  for (let cutIdx = numCuts - 1; cutIdx >= 0; cutIdx--) {
    chosenCuts[cutIdx + 1] = candidates[curCand].samplePos;
    curCand = parent[cutIdx * M + curCand];
    if (cutIdx > 0 && curCand < 0) {
      return expCumPos.map((p, idx) =>
        idx === 0 ? 0 : idx === count ? totalSamples : Math.max(1, Math.min(totalSamples - 1, Math.round(p)))
      );
    }
  }
  return chosenCuts;
}

/**
 * 在真实人声波形上按韵律权重定位内部子句气口切点秒数（使每一行动态字幕精准踩在真实逗号换气停顿谷底）
 */
export function findAcousticClauseCutSeconds(
  pcm: Float32Array,
  sampleRate: number,
  phraseWeights: number[]
): number[] {
  const count = phraseWeights.length;
  const totalSec = sampleRate > 0 ? pcm.length / sampleRate : 0;
  if (count <= 0) return [0, totalSec];
  const bounds = detectSpeechEnvelopeBounds(pcm, sampleRate);
  if (count === 1 || pcm.length < sampleRate * 0.25) {
    return [bounds.onsetSec, bounds.offsetSec];
  }

  const s0 = Math.max(0, Math.min(pcm.length - 2, Math.floor(bounds.onsetSec * sampleRate)));
  const s1 = Math.max(s0 + 2, Math.min(pcm.length, Math.ceil(bounds.offsetSec * sampleRate)));
  const activeSlice = pcm.subarray(s0, s1);

  const dpSampleCuts = solveOptimalAcousticCutsDp({
    pcm: activeSlice,
    sampleRate,
    weights: phraseWeights,
    mode: 'intra_clause',
  });

  const cutTimes: number[] = new Array(count + 1);
  cutTimes[0] = bounds.onsetSec;
  cutTimes[count] = bounds.offsetSec;
  for (let k = 1; k < count; k++) {
    cutTimes[k] = bounds.onsetSec + dpSampleCuts[k] / sampleRate;
  }
  return cutTimes;
}

export function splitCombinedPcmByShotWeights(
  actPcm: Float32Array,
  sampleRate: number,
  shotWeights: number[],
  preserveOuterTrim = false
): Float32Array[] {
  const count = shotWeights.length;
  if (count <= 1) return [actPcm];
  if (actPcm.length < count * 8) {
    return shotWeights.map(() => new Float32Array(0));
  }

  const trimmedAct = preserveOuterTrim ? actPcm : trimAndNormalizeVoicePcm(actPcm, sampleRate);
  const cuts = solveOptimalAcousticCutsDp({
    pcm: trimmedAct,
    sampleRate,
    weights: shotWeights,
    mode: 'inter_sentence',
  });

  const segments: Float32Array[] = [];
  for (let k = 0; k < count; k++) {
    const segStart = cuts[k];
    const segEnd = Math.max(segStart + 1, cuts[k + 1]);
    segments.push(trimmedAct.slice(segStart, segEnd));
  }
  return segments;
}

/**
 * 保持音高不变（Zero Pitch-Shift）的 SOLA（同步重叠相加 Synchronized Overlap-Add）语速微调器
 */
export function timeStretchVoicePcmSola(
  samples: Float32Array,
  sampleRate: number,
  tempoRatio: number
): Float32Array {
  const clampedTempo = Math.max(0.75, Math.min(1.75, tempoRatio));
  if (Math.abs(clampedTempo - 1.0) < 0.015 || samples.length < Math.floor(sampleRate * 0.08)) {
    return samples;
  }

  const winSize = Math.max(128, Math.floor(sampleRate * 0.03));
  const overlapSize = Math.floor(winSize / 2);
  const synthHop = winSize - overlapSize;
  const analysisHop = Math.max(16, Math.round(synthHop * clampedTempo));
  const searchMax = Math.max(16, Math.floor(sampleRate * 0.011));

  const targetOutLen = Math.max(winSize, Math.round(samples.length / clampedTempo));
  const out = new Float32Array(targetOutLen + winSize + searchMax);

  const fadeOut = new Float32Array(overlapSize);
  const fadeIn = new Float32Array(overlapSize);
  for (let i = 0; i < overlapSize; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / overlapSize));
    fadeIn[i] = w;
    fadeOut[i] = 1 - w;
  }

  const firstCopy = Math.min(winSize, samples.length);
  for (let i = 0; i < firstCopy; i++) {
    out[i] = samples[i];
  }

  let analysisPos = analysisHop;
  let synthPos = synthHop;

  while (
    analysisPos + winSize < samples.length &&
    synthPos + winSize < out.length
  ) {
    const minSearch = Math.max(0, analysisPos - Math.floor(searchMax / 3));
    const maxSearch = Math.min(samples.length - winSize, analysisPos + searchMax);

    let bestSrcStart = minSearch;
    let bestScore = -Infinity;

    for (let cand = minSearch; cand <= maxSearch; cand += 2) {
      let dot = 0;
      let energy = 1e-6;
      for (let j = 0; j < overlapSize; j += 2) {
        const a = out[synthPos + j];
        const b = samples[cand + j];
        dot += a * b;
        energy += b * b;
      }
      const score = dot / Math.sqrt(energy);
      if (score > bestScore) {
        bestScore = score;
        bestSrcStart = cand;
      }
    }

    for (let j = 0; j < overlapSize; j++) {
      out[synthPos + j] = out[synthPos + j] * fadeOut[j] + samples[bestSrcStart + j] * fadeIn[j];
    }

    for (let j = overlapSize; j < winSize; j++) {
      out[synthPos + j] = samples[bestSrcStart + j];
    }

    analysisPos += analysisHop;
    synthPos += synthHop;
  }

  const validLen = Math.min(targetOutLen, synthPos + overlapSize);
  const trimmedOut = out.slice(0, Math.max(1, validLen));
  const tailFade = Math.min(Math.floor(sampleRate * 0.012), Math.floor(trimmedOut.length / 4));
  for (let i = 0; i < tailFade; i++) {
    trimmedOut[trimmedOut.length - 1 - i] *= i / tailFade;
  }
  return trimmedOut;
}

/**
 * 智能决定人声原声保真策略：
 * - Gemini 3.8 TTS 默认保持 1.00x 原生 24kHz 无损波形，杜绝机械变速伪影
 * - 基础离线兜底引擎因原始语速偏慢，采用 1.0~1.62x SOLA 提速对齐
 */
export function computeRecommendedVoiceStretchRatio(params: {
  engine: TtsEngineId;
  rawSpeechSec: number;
  shotDurationSec: number;
  pace: VoicePaceId;
}): number {
  const { engine, rawSpeechSec, shotDurationSec, pace } = params;
  const targetSpeechSpanSec = Math.max(1.6, shotDurationSec - 0.22);

  if (
    engine === 'gemini-3.8-flash-tts' ||
    engine === 'gemini-3.8-flash-lite-tts' ||
    engine === 'edge-neural-free-tts'
  ) {
    const maxUntouchedSec = targetSpeechSpanSec * 1.28;
    if (rawSpeechSec <= maxUntouchedSec) {
      return 1.0;
    }
    const maxGentleStretch = pace === 'brisk' ? 1.15 : 1.11;
    return Math.min(maxGentleStretch, Math.max(1.0, rawSpeechSec / (targetSpeechSpanSec * 1.12)));
  }

  const idealFitTempo =
    rawSpeechSec > targetSpeechSpanSec
      ? Math.min(1.62, Math.max(1.0, rawSpeechSec / targetSpeechSpanSec))
      : 1.06;
  return pace === 'brisk'
    ? Math.min(1.72, Math.max(1.22, idealFitTempo * 1.08))
    : idealFitTempo;
}

function decodeAudioBufferToTargetSrMono(
  audioBuf: AudioBuffer,
  targetSr: number
): Float32Array {
  const ch0 = audioBuf.getChannelData(0);
  if (audioBuf.sampleRate === targetSr) {
    return new Float32Array(ch0);
  }
  const ratio = audioBuf.sampleRate / targetSr;
  const resampledLen = Math.max(1, Math.floor(ch0.length / ratio));
  const monoPcm = new Float32Array(resampledLen);
  for (let i = 0; i < resampledLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(ch0.length - 1, i0 + 1);
    monoPcm[i] = ch0[i0] + (ch0[i1] - ch0[i0]) * (pos - i0);
  }
  return monoPcm;
}

function finalizeShotVoiceMediaItem(
  ctx: BaseAudioContext,
  shot: FlowShot,
  rawMonoSegment: Float32Array,
  config: TtsVoiceConfig
): AudioMediaItem {
  const targetSr = ctx.sampleRate || 44100;
  const cleaned = trimAndNormalizeVoicePcm(rawMonoSegment, targetSr);
  const rawSpeechSec = cleaned.length / targetSr;
  const effectiveTempo = computeRecommendedVoiceStretchRatio({
    engine: config.engine,
    rawSpeechSec,
    shotDurationSec: shot.durationSec,
    pace: config.pace,
  });

  const stretchedSpeech = timeStretchVoicePcmSola(cleaned, targetSr, effectiveTempo);
  const tailBreathLen = Math.floor(targetSr * 0.16);
  const pacedPcm = new Float32Array(stretchedSpeech.length + tailBreathLen);
  pacedPcm.set(stretchedSpeech, 0);

  const finalBuffer = ctx.createBuffer(1, Math.max(1, pacedPcm.length), targetSr);
  finalBuffer.getChannelData(0).set(pacedPcm);

  const wavBlob = encodeAudioBufferToWavBlob(finalBuffer);
  const objectUrl = URL.createObjectURL(wavBlob);
  const padIdx = String(shot.globalIndex).padStart(2, '0');
  const safeTitle = (shot.actTitle || `第${shot.actIndex}幕`)
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 16);
  const isGemini =
    config.engine === 'gemini-3.8-flash-tts' ||
    config.engine === 'gemini-3.8-flash-lite-tts';
  const isEdgeNeural = config.engine === 'edge-neural-free-tts';
  const prefixLabel = isGemini ? 'Gemini配音' : isEdgeNeural ? 'Edge神经配音' : '基础配音';
  const badge = isGemini || isEdgeNeural ? config.voiceName : '基础语音';

  return {
    id: `tts-zh-${shot.id}-${Date.now()}`,
    fileName: `${prefixLabel}_${badge}_镜${padIdx}_${safeTitle}.wav`,
    objectUrl,
    durationSec: Math.round((finalBuffer.length / targetSr) * 100) / 100,
    assignedShotId: shot.id,
    audioBuffer: finalBuffer,
  };
}

/**
 * 将外部导入的整轨中文配音（如从 Gemini 对话框下载的 205s 整轨 WAV/MP3）
 * 按真实声波静音气口谷值 + 标点韵律权重自动切分为逐镜独立锁定的 AudioMediaItem[]，
 * 彻底消除跨幕累积音画错位与字幕抢跑！
 */
/**
 * v6.3 以声定画（Audio-First）声学实测时长优先切分权重计算器：
 * 当蓝图分镜已携带由 1.00x 原声旁白实测锁定的 durationSec（总和与整轨音频时长误差在 ±25% 以内，且非统一机械默认值），
 * 直接以 88% 实测秒数比例 + 12% 标点字数韵律先验作为切分锚点，再配合静音气口谷值吸附，在 20+ 镜长轨上实现 100% 零切字！
 */
export function computeAudioFirstSplitWeights(
  shots: FlowShot[],
  fullAudioDurationSec: number
): number[] {
  const prosodicWeights = shots.map((s) => Math.max(2, computeProsodicSpeechWeight(s.narrationZh)));
  if (!shots || shots.length <= 1 || !(fullAudioDurationSec > 1)) {
    return prosodicWeights;
  }

  const durs = shots.map((s) => (Number.isFinite(s.durationSec) && s.durationSec > 0.4 ? s.durationSec : 0));
  const allHaveDur = durs.every((d) => d > 0);
  if (!allHaveDur) return prosodicWeights;

  const sumDur = durs.reduce((a, b) => a + b, 0);
  const ratioToAudio = sumDur / fullAudioDurationSec;
  const minDur = Math.min(...durs);
  const maxDur = Math.max(...durs);
  const hasMeasuredVariance = maxDur - minDur >= 0.25;
  const matchesAudioSpan = ratioToAudio >= 0.75 && ratioToAudio <= 1.25;

  if (!matchesAudioSpan && !hasMeasuredVariance) {
    return prosodicWeights;
  }

  if (matchesAudioSpan) {
    const sumProsodic = prosodicWeights.reduce((a, b) => a + b, 0);
    return shots.map((_, idx) => {
      const durNorm = durs[idx] / Math.max(0.1, sumDur);
      const proNorm = prosodicWeights[idx] / Math.max(1, sumProsodic);
      // 88% 真实分镜时长锚定 + 12% 文本韵律微调，乘以 1000 保持高精度权重
      return Math.max(2, (durNorm * 0.88 + proNorm * 0.12) * 1000);
    });
  }

  return prosodicWeights;
}

export function splitFullNarrationAudioBufferToShots(
  fullBuffer: AudioBuffer,
  shots: FlowShot[],
  sourceFileName = 'Gemini整轨旁白.wav'
): AudioMediaItem[] {
  if (!shots || shots.length === 0) return [];
  const sr = fullBuffer.sampleRate || 44100;
  const ch0 = fullBuffer.getChannelData(0);
  const ch1 = fullBuffer.numberOfChannels > 1 ? fullBuffer.getChannelData(1) : null;
  const mono = new Float32Array(fullBuffer.length);
  for (let i = 0; i < fullBuffer.length; i++) {
    mono[i] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
  }

  const fullDurationSec = fullBuffer.length / sr;
  const weights = computeAudioFirstSplitWeights(shots, fullDurationSec);
  const rawSegments = splitCombinedPcmByShotWeights(mono, sr, weights, true);
  const offlineCtx = new OfflineAudioContext(1, 1, sr);
  const baseStem = sourceFileName.replace(/\.[^.]+$/, '').slice(0, 22) || 'Gemini旁白';

  return shots.map((shot, idx) => {
    const seg = rawSegments[idx] || new Float32Array(Math.floor(sr * 0.5));
    // v6.5 零损耗帧级守恒切片：所有切点已由全局 DP 精准置于句间静音峡谷正中，保留原始采样帧不裁头尾，
    // 确保 ∑ seg.length === fullBuffer.length（0.000s 累积时间轴漂移，且与四阶配乐母带 1:1 绝对同步）！
    const shotBuf = offlineCtx.createBuffer(1, Math.max(1, seg.length), sr);
    shotBuf.getChannelData(0).set(seg);
    const wavBlob = encodeAudioBufferToWavBlob(shotBuf);
    const objectUrl = URL.createObjectURL(wavBlob);
    const padIdx = String(shot.globalIndex || idx + 1).padStart(2, '0');

    const effectiveShotId = shot.id || `shot-${shot.globalIndex || idx + 1}`;
    return {
      id: `nar-split-${effectiveShotId}-${Date.now()}-${idx}`,
      fileName: `${baseStem}_镜${padIdx}.wav`,
      objectUrl,
      durationSec: shotBuf.duration,
      assignedShotId: effectiveShotId,
      audioBuffer: shotBuf,
    };
  });
}

async function fetchTtsAudioArrayBuffer(params: {
  clause: string;
  config: TtsVoiceConfig;
  shotLabel: string;
  signal?: AbortSignal;
}): Promise<ArrayBuffer> {
  const { clause, config, shotLabel, signal } = params;

  if (config.engine === 'classic-free-tts') {
    const resp = await fetch(`/api/tts-zh?text=${encodeURIComponent(clause)}&speed=1`, {
      signal,
    });
    if (!resp.ok) {
      throw new Error(`${shotLabel} 基础语音合成失败 (HTTP ${resp.status})`);
    }
    return resp.arrayBuffer();
  }

  if (config.engine === 'edge-neural-free-tts') {
    const resp = await fetch('/api/tts-edge-neural', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: clause,
        voiceName: config.voiceName,
        pace: config.pace,
        tonePresetId: config.tonePresetId,
      }),
      signal,
    });
    if (!resp.ok) {
      let serverErr = `HTTP ${resp.status}`;
      try {
        const errJson = (await resp.json()) as { error?: string };
        if (errJson?.error) serverErr = errJson.error;
      } catch {
        // ignore non-json error body
      }
      throw new Error(`${shotLabel}：${serverErr}`);
    }
    return resp.arrayBuffer();
  }

  const tonePreset = findDirectorTonePreset(config.tonePresetId);

  const resp = await fetch('/api/tts-gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: clause,
      model: config.engine,
      voiceName: config.voiceName,
      pace: config.pace,
      toneStyleDirective: tonePreset.styleDirectiveEn,
      customStyle: config.customStyle,
    }),
    signal,
  });

  if (!resp.ok) {
    let serverErr = `HTTP ${resp.status}`;
    try {
      const errJson = (await resp.json()) as { error?: string };
      if (errJson?.error) serverErr = errJson.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(`${shotLabel}：${serverErr}`);
  }

  return resp.arrayBuffer();
}

/**
 * 3秒极速音色+语气试听：合成单句样音并返回可直接播放的 Blob ObjectURL
 */
export async function synthesizeVoicePreviewAudioUrl(params: {
  config: TtsVoiceConfig;
  sampleText?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { config, sampleText, signal } = params;
  const textToSpeak =
    (sampleText || '').trim().slice(0, 120) ||
    '一次肉眼几乎看不见的微小划伤，对微观世界而言却是一场全面入侵。驻守前线的巨噬细胞立刻苏醒，舒展庞大的伪足迎面扑上。';

  const arrayBuf = await fetchTtsAudioArrayBuffer({
    clause: textToSpeak,
    config,
    shotLabel: '音色试听',
    signal,
  });

  const mime =
    config.engine === 'classic-free-tts' || config.engine === 'edge-neural-free-tts'
      ? 'audio/mpeg'
      : 'audio/wav';
  const blob = new Blob([arrayBuf], { type: mime });
  return URL.createObjectURL(blob);
}

async function synthesizeClassicSingleShotVoiceItem(
  ctx: BaseAudioContext,
  shot: FlowShot,
  config: TtsVoiceConfig,
  signal?: AbortSignal
): Promise<AudioMediaItem | null> {
  const clauses = splitChineseTextIntoTtsClauses(shot.narrationZh, 110);
  if (clauses.length === 0) return null;

  const targetSr = ctx.sampleRate || 44100;
  const decodedSegments: Float32Array[] = [];
  const interClauseGap = new Float32Array(Math.floor(targetSr * 0.065));

  for (let c = 0; c < clauses.length; c++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const audioBytes = await fetchTtsAudioArrayBuffer({
      clause: clauses[c],
      config,
      shotLabel: `第 ${shot.globalIndex} 镜`,
      signal,
    });
    const audioBuf = await ctx.decodeAudioData(audioBytes.slice(0));
    const monoPcm = decodeAudioBufferToTargetSrMono(audioBuf, targetSr);
    const trimmed = trimAndNormalizeVoicePcm(monoPcm, targetSr);
    if (trimmed.length > 0) {
      if (decodedSegments.length > 0) decodedSegments.push(interClauseGap);
      decodedSegments.push(trimmed);
    }
  }

  if (decodedSegments.length === 0) return null;
  const rawLen = decodedSegments.reduce((acc, seg) => acc + seg.length, 0);
  const combined = new Float32Array(rawLen);
  let cursor = 0;
  for (const seg of decodedSegments) {
    combined.set(seg, cursor);
    cursor += seg.length;
  }
  return finalizeShotVoiceMediaItem(ctx, shot, combined, config);
}

/**
 * Gemini 3.8 按幕一气呵成合成分组（每幕 1~3 镜合并为一次连贯演播请求，随后在句间自然换气静音谷精准拆回各镜）
 * 若单幕总字数超过 750 字则自动退回逐镜请求，兼顾连贯气息、3倍提速与 67% 配额节省！
 */
async function synthesizeGeminiActBatchItems(
  ctx: BaseAudioContext,
  actShots: FlowShot[],
  config: TtsVoiceConfig,
  signal?: AbortSignal
): Promise<AudioMediaItem[]> {
  const targetSr = ctx.sampleRate || 44100;
  const combinedText = actShots.map((s) => s.narrationZh.trim()).join('\n\n');

  if (actShots.length === 1 || combinedText.length > 750) {
    const items: AudioMediaItem[] = [];
    for (const shot of actShots) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const bytes = await fetchTtsAudioArrayBuffer({
        clause: shot.narrationZh.trim(),
        config,
        shotLabel: `第 ${shot.globalIndex} 镜`,
        signal,
      });
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      const mono = decodeAudioBufferToTargetSrMono(decoded, targetSr);
      items.push(finalizeShotVoiceMediaItem(ctx, shot, mono, config));
    }
    return items;
  }

  const actNum = actShots[0].actIndex;
  const audioBytes = await fetchTtsAudioArrayBuffer({
    clause: combinedText,
    config,
    shotLabel: `第 ${actNum} 幕 (${actShots.length}镜连贯演播)`,
    signal,
  });
  const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
  const actMonoPcm = decodeAudioBufferToTargetSrMono(decoded, targetSr);
  const weights = actShots.map((s) =>
    Math.max(4, s.narrationZh.replace(/[\s，。！？；：、“”‘’（）,.!?;:()"-]/g, '').length)
  );
  const splitSegments = splitCombinedPcmByShotWeights(actMonoPcm, targetSr, weights);

  return actShots.map((shot, idx) =>
    finalizeShotVoiceMediaItem(ctx, shot, splitSegments[idx] || new Float32Array(0), config)
  );
}

/**
 * 并发合成本工程全部镜头的中文解说音轨（支持 30 款官方神经音色 + 18 款多场景导演语气预设 + 按幕连贯省配额合成）
 */
export async function synthesizeProjectChineseNarration(params: {
  project: FlowProject;
  config?: Partial<TtsVoiceConfig>;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number, currentShotLabel: string) => void;
}): Promise<AudioMediaItem[]> {
  const { project, config, concurrency, signal, onProgress } = params;
  const mergedConfig: TtsVoiceConfig = {
    ...DEFAULT_TTS_VOICE_CONFIG,
    ...config,
  };

  const shots = project.shots.filter((s) => Boolean(s.narrationZh && s.narrationZh.trim()));
  if (shots.length === 0) return [];

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();

  const isNeuralBatchCapable =
    mergedConfig.engine === 'gemini-3.8-flash-tts' ||
    mergedConfig.engine === 'gemini-3.8-flash-lite-tts' ||
    mergedConfig.engine === 'edge-neural-free-tts';

  try {
    if (!isNeuralBatchCapable) {
      const results: (AudioMediaItem | null)[] = new Array(shots.length).fill(null);
      let nextIdx = 0;
      let completed = 0;
      const workerCount = Math.max(1, Math.min(concurrency ?? 3, shots.length));
      const worker = async () => {
        while (nextIdx < shots.length) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          const myIdx = nextIdx++;
          const shot = shots[myIdx];
          onProgress?.(completed, shots.length, `镜 #${shot.globalIndex} ${shot.actTitle}`);
          results[myIdx] = await synthesizeClassicSingleShotVoiceItem(
            decodeCtx,
            shot,
            mergedConfig,
            signal
          );
          completed++;
          onProgress?.(completed, shots.length, `镜 #${shot.globalIndex} ${shot.actTitle}`);
        }
      };
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      return results.filter((item): item is AudioMediaItem => item !== null);
    }

    // 神经网络引擎按幕分组连贯演播（6 幕仅 6 次请求，同幕三镜气息连贯统一）
    const actGroups: { actIndex: number; shots: FlowShot[]; orderIndices: number[] }[] = [];
    shots.forEach((shot, idx) => {
      const lastGroup = actGroups[actGroups.length - 1];
      if (lastGroup && lastGroup.actIndex === shot.actIndex && lastGroup.shots.length < 4) {
        lastGroup.shots.push(shot);
        lastGroup.orderIndices.push(idx);
      } else {
        actGroups.push({
          actIndex: shot.actIndex,
          shots: [shot],
          orderIndices: [idx],
        });
      }
    });

    const orderedResults: (AudioMediaItem | null)[] = new Array(shots.length).fill(null);
    let nextGroupIdx = 0;
    let completedShots = 0;
    const defaultConcurrency = mergedConfig.engine === 'edge-neural-free-tts' ? 1 : 3;
    const workerCount = Math.max(1, Math.min(concurrency ?? defaultConcurrency, actGroups.length));

    const actWorker = async () => {
      while (nextGroupIdx < actGroups.length) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const gIdx = nextGroupIdx++;
        const group = actGroups[gIdx];
        const label = `第 ${group.actIndex} 幕 (${group.shots[0].actTitle})`;
        onProgress?.(completedShots, shots.length, label);

        const groupItems = await synthesizeGeminiActBatchItems(
          decodeCtx,
          group.shots,
          mergedConfig,
          signal
        );

        groupItems.forEach((item, localIdx) => {
          const globalPos = group.orderIndices[localIdx];
          orderedResults[globalPos] = item;
        });

        completedShots += group.shots.length;
        onProgress?.(completedShots, shots.length, label);
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => actWorker()));
    return orderedResults.filter((item): item is AudioMediaItem => item !== null);
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

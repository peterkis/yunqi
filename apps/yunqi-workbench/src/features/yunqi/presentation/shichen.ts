type ShichenBranch = '子' | '丑' | '寅' | '卯' | '辰' | '巳' | '午' | '未' | '申' | '酉' | '戌' | '亥';

export interface ShichenViewModel {
  readonly branch: ShichenBranch;
  readonly label: string;
  readonly timeRange: string;
  readonly message: string;
  readonly tint: 'morning' | 'noon' | 'afternoon' | 'night';
}

const SHICHEN: readonly ShichenViewModel[] = [
  { branch: '子', label: '子时', timeRange: '23:00–01:00', message: '夜已深，给自己留一点安静。', tint: 'night' },
  { branch: '丑', label: '丑时', timeRange: '01:00–03:00', message: '夜色深，忙完记得歇一歇。', tint: 'night' },
  { branch: '寅', label: '寅时', timeRange: '03:00–05:00', message: '天将明，片刻舒展也很好。', tint: 'night' },
  { branch: '卯', label: '卯时', timeRange: '05:00–07:00', message: '晨光起，让视线稍作远眺。', tint: 'morning' },
  { branch: '辰', label: '辰时', timeRange: '07:00–09:00', message: '新的一天，按自己的节奏来。', tint: 'morning' },
  { branch: '巳', label: '巳时', timeRange: '09:00–11:00', message: '忙碌之间，记得喝一口水。', tint: 'morning' },
  { branch: '午', label: '午时', timeRange: '11:00–13:00', message: '午间若方便，休息片刻。', tint: 'noon' },
  { branch: '未', label: '未时', timeRange: '13:00–15:00', message: '午后缓一缓，轻轻舒展肩颈。', tint: 'noon' },
  { branch: '申', label: '申时', timeRange: '15:00–17:00', message: '看向远处，让目光歇一歇。', tint: 'afternoon' },
  { branch: '酉', label: '酉时', timeRange: '17:00–19:00', message: '日暮渐近，给忙碌留一点余地。', tint: 'afternoon' },
  { branch: '戌', label: '戌时', timeRange: '19:00–21:00', message: '灯光初上，留片刻给自己。', tint: 'night' },
  { branch: '亥', label: '亥时', timeRange: '21:00–23:00', message: '夜深了，愿片刻安静与你相伴。', tint: 'night' },
];

export function shichenForLocalTime(localTime: string): ShichenViewModel | undefined {
  // Both the service and desktop host already normalize their Beijing clock.
  const hour = localTime.match(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):/);
  return hour ? SHICHEN[Math.floor((Number(hour[1]) + 1) / 2) % SHICHEN.length] : undefined;
}

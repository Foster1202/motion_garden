export type TrackingMode = 'full' | 'partial' | 'lost';

export const TRACKING_MODE_LABEL: Record<TrackingMode, string> = {
  full: 'Full Tracking',
  partial: 'Partial Tracking',
  lost: 'Tracking Lost',
};

export const CAMERA_STATUS = {
  full: '鏡頭追蹤正常', partial: '局部追蹤中', lost: '正在尋找動作',
  opening: '正在開啟鏡頭', unavailable: '鏡頭未開啟 · 可用按鍵',
};

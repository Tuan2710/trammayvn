export type TopoType = 'valley_basin' | 'saddle_ridge' | 'high_ridge' | 'isolated_peak';

export interface InternalSpot {
  name: string;
  short: string;
  region: 'north' | 'central';
  isTrek: boolean;
  elevHint: string;
  topoType: TopoType;
  windAspect: number;
  valLat: number;
  valLon: number;
  lat: number;
  lon: number;
  bortle: number;
  elev: number;
  valElev: number;
}

export interface PublicSpot {
  idx: number;
  name: string;
  short: string;
  region: 'north' | 'central';
  isTrek: boolean;
  elevHint: string;
  lat: number;
  lon: number;
  bortle: number;
  elev: number;
}

export interface LightSource {
  name: string;
  lat: number;
  lon: number;
  radius: number;
  maxBortle: number;
}

export interface FrostSignaturePeak {
  pattern: RegExp;
  title: string;
  note: string;
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface ValleyPoint {
  lat: number;
  lon: number;
  elevation: number;
}

export interface TerrainResult {
  peakElev: number;
  valleyPt: ValleyPoint;
  srHorizonAngle: number;
  srBlockingRidgeElev: number;
  ssHorizonAngle: number;
  ssBlockingRidgeElev: number;
}

export interface WmoDecoded {
  icon: string;
  label: string;
}

export interface CloudSeaBreakdown {
  ptsValleyCloud: number;
  ptsHeightMargin: number;
  ptsInversionCap: number;
  ptsWindHold: number;
  ptsClarity: number;
}

export interface CloudSeaMetrics {
  engine: 'profile' | 'legacy';
  cloudBaseASL: number;
  cloudTopASL: number | null;
  upperCloudBase?: number | null;
  upperCloudTop?: number | null;
  cloudThickness: number;
  clearance: number | null;
  effectiveClearance: number | null;
  orographicUpliftM?: number;
  postRainBoost?: number;
  confidence: string;
  regimeLabel?: string;
  burnOffEstimate?: string | null;
  peakToBaseDiff: number;
  cloudSeaScore: number;
  cloudType: string;
  cloudBadgeColor: string;
  isPeakFoggedIn: boolean;
  gridBiasCorrected?: boolean;
  peakElev?: number;
  gridElev?: number;
  peakFreeWS?: number | null;
  hasTrueInversion: boolean;
  hasDrySubsidenceCap?: boolean;
  isIsothermalCap: boolean;
  maxInvDelta: number;
  actualTempDelta: number;
  actualLapseRate: number;
  inversionStrength: string;
  inversionBonus: number;
  breakdown: CloudSeaBreakdown;
}

export interface ThunderRiskResult {
  level: 'EXTREME' | 'HIGH' | 'MODERATE' | 'LOW';
  cape: number;
  effectiveCape: number;
  label: string;
  shortLabel: string;
  advice: string;
  badgeClass: string;
  textColor: string;
}

export interface FrostRiskResult {
  level: 'ICE_FREEZE' | 'FROST_WATCH' | 'COLD_ADVISORY' | 'NONE';
  shortBadge: string;
  headline: string;
  detail: string;
  sigProfile: { title: string; note: string } | null;
  badgeClass: string;
}

export interface DaylightInfoResult {
  srStr: string;
  ssStr: string;
  effectiveSsStr: string;
  forestDarkStr: string;
  civilDuskStr: string;
  daylightMins: number;
  daylightShort: string;
  daylightLong: string;
  terrainLossMins: number;
  descentMins: number;
  descentTierLabel: string;
  safeDescentStr: string;
  adjustmentNote: string;
}

export interface HourlyTrekSafetyResult {
  score: number;
  level: string;
  badge: string;
  colorClass: string;
  exposure: number;
  pillars: {
    thermal: number;
    storm: number;
    wind: number;
    trailHydro: number;
    visibility: number;
  };
  synergyPenalty: number;
  dominantKey: string;
  dominantLabel: string;
  thermalMode: string;
  advice: string;
}

export interface DailyTrekSafetyResult {
  safetyScore: number;
  safetyLevel: string;
  safetyBadge: string;
  shortTierLabel: string;
  safetyBg: string;
  exposureFactor: number;
  pillars: {
    thermal: number;
    storm: number;
    wind: number;
    trailHydro: number;
    visibility: number;
  };
  synergyNotes: string[];
  bestWindowLabel: string;
  avoidWindowLabel: string;
  gearChecklist: Array<{ icon: string; text: string }>;
  riskNotes: string[];
  trailStateLabel: { text: string; color: string };
  summaryHtml: string;
  summaryPlain: string;
}

export interface CelestialHourPoint {
  hr: number;
  sunAltDeg: number;
  moonAltDeg: number;
  moonPct: number;
  gcAltDeg: number;
  gcAzDeg: number;
  gcAzCompass: string;
}

export interface MilkyWayWindowResult {
  visible: boolean;
  maxAlt: number;
  mwPhotoScore: number;
  mwRatingLabel: string;
  summary: string;
}

export interface HourlyForecastSlot {
  hr: number;
  timeStr: string;
  isNight: boolean;
  temp: number;
  windChill: number;
  windChillGust: number;
  isWindChill: boolean;
  isHeatStress: boolean;
  chillDrop: number;
  dew: number;
  rh: number;
  rawGridRh: number;
  wind: number;
  gust: number;
  windDirDeg: number;
  windDirText: string;
  cTot: number;
  cLow: number;
  cMid: number;
  cHigh: number;
  effCloud: number;
  vTemp: number;
  vDew: number;
  vCLow: number;
  visKm: number;
  rawGridVisKm: number;
  gridBiasCorrected: boolean;
  rainProb: number;
  rainMm: number;
  prevRainMm: number;
  rainNext24: number;
  rainNext48: number;
  cape: number;
  thunderRisk: ThunderRiskResult;
  freezingLevelASL: number;
  fogRisk: number;
  uv: number;
  cloudBaseASL: number;
  cloudSeaScore: number;
  cloudMetrics: CloudSeaMetrics;
  t850: number | null;
  t925: number | null;
  actualTempDelta: number;
  actualLapseRate: number;
  inversionStrength: string;
  inversionBonus: number;
  wmoCode: number;
  rawWmoCode: number;
  wmo: WmoDecoded;
  trekSafety: HourlyTrekSafetyResult;
}

export interface DayForecastResult {
  dayIdx: number;
  dateStr: string;
  rain24h: number;
  rain48h: number;
  prev24hRain: number;
  srHourExact: number;
  ssHourExact: number;
  srTime: string;
  ssTime: string;
  temp: number;
  tempMax: number;
  tempMin: number;
  dew: number;
  lapseShift: number;
  gridElev: number;
  wmoCode: number;
  wmoInfo: WmoDecoded;
  rainProb: number;
  rainMm: number;
  uvMax: number;
  pressureHpa: number;
  windDirDeg: number;
  windDirText: string;
  hourly24: HourlyForecastSlot[];
  rh: number;
  visKm: number;
  cTot: number;
  cLow: number;
  cMid: number;
  cHigh: number;
  wind: number;
  vTemp: number;
  vDew: number;
  vCLow: number;
  t850: number | null;
  t925: number | null;
  gh850: number | null;
  eastBlock: number;
  westBlock: number;
  isRain48Partial: boolean;
  srCTot: number;
  srCHigh: number;
  srCMid: number;
  srCLow: number;
  srVisKm: number;
  srRainMm: number;
  srIsFoggedIn: boolean;
  ssCTot: number;
  ssCHigh: number;
  ssCMid: number;
  ssCLow: number;
  ssVisKm: number;
  ssRainMm: number;
  ssIsFoggedIn: boolean;
  nightCloud: number;
  windChillMin: number;
  coldestHour: number;
  capeMax: number;
  thunderPeakHour: number;
  freezingLevelMin: number;
  gustMax: number;
  windMax: number;
  maxHourlyRainMm: number;
  fogHoursCount: number;
  visMin: number;
  frostRisk: FrostRiskResult;
  thunderSummary: ThunderRiskResult;
  daylightInfo: DaylightInfoResult;
  trekSafety: DailyTrekSafetyResult;
  horizonConfidence: {
    label: string;
    badge: string;
    note: string;
  };
  moonPct: number;
  moonSetStr: string;
  moonStatusNote: string;
  nightCloudEff?: number;
  bestAstroHour: number;
  bestAstroHourLabel: string;
  bestAstroIsNextDay: boolean;
  bestEveningHour: number;
  astroRatingLabel: string;
  sunriseScore: number;
  sunsetScore: number;
  astroScore: number;
  skyQualityScore: number;
  milkyWayVisible: boolean;
  mwPhotoScore: number;
  mwRatingLabel: string;
  mwWindow: MilkyWayWindowResult;
  celestial24: CelestialHourPoint[];
  cloudSeaScore: number;
  cloudType: string;
  cloudBadgeColor: string;
  cloudBaseASL: number;
  cloudTopASL: number | null;
  upperCloudBase: number | null;
  cloudEngine: 'profile' | 'legacy';
  cloudConfidence: string;
  peakToBaseDiff: number;
  bestCloudWindowLabel: string;
  peakWindowHour: number;
  peakSlotScore: number;
  peakInversion: {
    strength: string;
    delta: number;
    t850: number | null;
    t925: number | null;
  };
  breakdown: CloudSeaBreakdown;
  ens?: {
    members: number;
    rainPct: number;
    valleyCloudPct: number | null;
    dawnLow: number;
    dawnHigh: number;
    agreement: number | null;
  };
}

export interface EnsembleDayUpdate {
  ens: {
    members: number;
    rainPct: number;
    valleyCloudPct: number | null;
    dawnLow: number;
    dawnHigh: number;
    agreement: number | null;
  };
  horizonConfidence: {
    label: string;
    badge: string;
    note: string;
  };
}

export interface SanitizedSpotMeta {
  lat: number;
  lon: number;
  name: string;
  short: string;
  bortle: number;
  elevation: number;
  valleyElevation: number;
  reliefDrop: number;
  topoTypeLabel: string;
  srHorizonAngle: number;
  srBlockingRidgeElev: number;
  ssHorizonAngle: number;
  ssBlockingRidgeElev: number;
  modelGridElevation: number;
}

export interface ForecastResponsePayload {
  spot: SanitizedSpotMeta;
  modelLabel: string;
  fromCache: boolean;
  days: DayForecastResult[];
}

export interface BoardDayResult {
  dateStr: string;
  wmo: WmoDecoded;
  wmoCode: number;
  tMax: number;
  tMin: number;
  tempMax: number;
  tempMin: number;
  windChillMin: number;
  freezingLevelMin: number;
  frostRisk: FrostRiskResult;
  capeMax: number;
  thunderPeakHour: number;
  rain24h: number;
  rain48h: number;
  prev24hRain: number;
  maxHourlyRainMm: number;
  fogHoursCount: number;
  visMin: number;
  gustMax: number;
  windMax: number;
  isRain48Partial: boolean;
  dawnHour: number;
  daylightInfo: DaylightInfoResult;
  dawnTemp: number;
  rh: number;
  cLow: number;
  cTot: number;
  rainProb: number;
  rainMm: number;
  hasCloudSea: boolean;
  cloudSeaScore: number;
  bestCloudHour: number;
  trekSafety: DailyTrekSafetyResult;
}

export interface BoardSpotItem {
  spot: PublicSpot;
  days: BoardDayResult[];
}

export interface SkyHorizonLayers {
  near: number[];
  mid: number[];
  far: number[];
}

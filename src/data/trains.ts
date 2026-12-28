import type { BetweenTrainResult, LocoType, TrainCategory, TrainDef, TrainStop } from '../types/railway';
import { getStation } from './stations';
import { computeLiveSnapshot } from '../utils/telemetry';

interface RawStop {
  c: string;
  arr: string | null; // "HH:MM" or null
  dep: string | null; // "HH:MM" or null
  km: number;
  pf: number;
  day?: number;
}

interface RawTrain {
  no: string;
  name: string;
  short: string;
  cat: TrainCategory;
  loco: LocoType;
  max: number;
  days?: number[];
  zone: string;
  pantry?: boolean;
  coaches: string[];
  stops: RawStop[];
}

function toMin(t: string | null, day = 1): number | null {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return (day - 1) * 1440 + h * 60 + m;
}

function buildTrain(raw: RawTrain): TrainDef {
  const stops: TrainStop[] = raw.stops.map((s) => {
    const st = getStation(s.c);
    if (!st) throw new Error(`Unknown station code ${s.c} in train ${raw.no}`);
    const day = s.day ?? 1;
    return {
      code: st.code,
      name: st.name,
      lat: st.lat,
      lng: st.lng,
      arrMin: toMin(s.arr, day),
      depMin: toMin(s.dep, day),
      distKm: s.km,
      pf: s.pf,
      day,
    };
  });

  return {
    number: raw.no,
    name: raw.name,
    shortName: raw.short,
    category: raw.cat,
    loco: raw.loco,
    maxSpeedKmh: raw.max,
    runDays: raw.days ?? [0, 1, 2, 3, 4, 5, 6],
    zone: raw.zone,
    pantry: raw.pantry ?? true,
    coaches: raw.coaches,
    stops,
  };
}

const VB_COACHES = ['C1', 'C2', 'C3', 'C4', 'E1', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12', 'E2', 'C13', 'C14'];
const RAJ_COACHES = ['EOG', 'H1', 'A1', 'A2', 'A3', 'A4', 'PC', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'EOG'];
const SHAT_COACHES = ['EOG', 'E1', 'E2', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'EOG'];
const EXP_COACHES = ['EOG', 'GEN', 'GEN', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'PC', 'B1', 'B2', 'B3', 'B4', 'A1', 'A2', 'GEN', 'SLR'];
const PASS_COACHES = ['SLR', 'GEN', 'GEN', 'GEN', 'S1', 'S2', 'GEN', 'GEN', 'GEN', 'SLR'];
const EMU_COACHES = ['MC1', 'TC1', 'FC1', 'TC2', 'MC2', 'TC3', 'FC2', 'TC4', 'MC3', 'TC5', 'MC4', 'TC6'];

const RAW_TRAINS: RawTrain[] = [
  // ─── VANDE BHARAT EXPRESS ──────────────────────────────────────────
  {
    no: '22436',
    name: 'New Delhi – Varanasi Vande Bharat Express',
    short: 'NDLS–BSB Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 160,
    days: [0, 1, 2, 3, 5, 6],
    zone: 'NR',
    coaches: VB_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '06:00', km: 0, pf: 16 },
      { c: 'CNB', arr: '10:08', dep: '10:10', km: 441, pf: 4 },
      { c: 'PRYJ', arr: '12:08', dep: '12:10', km: 635, pf: 6 },
      { c: 'BSB', arr: '14:00', dep: null, km: 759, pf: 1 },
    ],
  },
  {
    no: '20901',
    name: 'Mumbai Central – Gandhinagar Vande Bharat',
    short: 'MMCT–GNC Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 160,
    days: [0, 1, 2, 4, 5, 6],
    zone: 'WR',
    coaches: VB_COACHES,
    stops: [
      { c: 'MMCT', arr: null, dep: '06:00', km: 0, pf: 1 },
      { c: 'BVI', arr: '06:23', dep: '06:25', km: 30, pf: 5 },
      { c: 'VAPI', arr: '08:02', dep: '08:04', km: 168, pf: 2 },
      { c: 'ST', arr: '08:55', dep: '08:58', km: 263, pf: 1 },
      { c: 'BRC', arr: '10:13', dep: '10:16', km: 393, pf: 1 },
      { c: 'ADI', arr: '11:25', dep: '11:30', km: 493, pf: 1 },
      { c: 'GNC', arr: '12:25', dep: null, km: 522, pf: 1 },
    ],
  },
  {
    no: '20171',
    name: 'Rani Kamalapati – Hazrat Nizamuddin Vande Bharat',
    short: 'RKMP–NZM Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 160,
    days: [0, 1, 2, 3, 4, 5],
    zone: 'WCR',
    coaches: VB_COACHES,
    stops: [
      { c: 'RKMP', arr: null, dep: '05:40', km: 0, pf: 1 },
      { c: 'VGLJ', arr: '08:46', dep: '08:48', km: 291, pf: 4 },
      { c: 'GWL', arr: '09:48', dep: '09:50', km: 389, pf: 2 },
      { c: 'AGC', arr: '11:23', dep: '11:25', km: 507, pf: 1 },
      { c: 'NZM', arr: '13:10', dep: null, km: 701, pf: 7 },
    ],
  },
  {
    no: '20607',
    name: 'Chennai Central – Mysuru Vande Bharat',
    short: 'MAS–MYS Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 130,
    days: [0, 1, 2, 4, 5, 6],
    zone: 'SR',
    coaches: VB_COACHES,
    stops: [
      { c: 'MAS', arr: null, dep: '05:50', km: 0, pf: 2 },
      { c: 'KPD', arr: '07:23', dep: '07:25', km: 130, pf: 2 },
      { c: 'SBC', arr: '10:20', dep: '10:25', km: 359, pf: 7 },
      { c: 'MYS', arr: '12:20', dep: null, km: 497, pf: 6 },
    ],
  },
  {
    no: '22301',
    name: 'Howrah – New Jalpaiguri Vande Bharat',
    short: 'HWH–NJP Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 130,
    days: [0, 1, 2, 4, 5, 6],
    zone: 'ER',
    coaches: VB_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '05:55', km: 0, pf: 7 },
      { c: 'BWN', arr: '07:05', dep: '07:07', km: 95, pf: 2 },
      { c: 'MLDT', arr: '10:32', dep: '10:35', km: 332, pf: 1 },
      { c: 'KNE', arr: '12:28', dep: '12:30', km: 477, pf: 1 },
      { c: 'NJP', arr: '13:25', dep: null, km: 564, pf: 1 },
    ],
  },
  {
    no: '20631',
    name: 'Thiruvananthapuram – Kasaragod Vande Bharat',
    short: 'TVC–KGQ Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 130,
    days: [0, 1, 2, 3, 5, 6],
    zone: 'SR',
    coaches: VB_COACHES,
    stops: [
      { c: 'TVC', arr: null, dep: '05:20', km: 0, pf: 1 },
      { c: 'ERS', arr: '08:35', dep: '08:38', km: 220, pf: 1 },
      { c: 'CLT', arr: '11:38', dep: '11:40', km: 414, pf: 1 },
      { c: 'KGQ', arr: '13:25', dep: null, km: 586, pf: 1 },
    ],
  },
  {
    no: '20833',
    name: 'Visakhapatnam – Secunderabad Vande Bharat',
    short: 'VSKP–SC Vande Bharat',
    cat: 'vande_bharat',
    loco: 'VB-SET',
    max: 130,
    days: [1, 2, 3, 4, 5, 6],
    zone: 'ECoR',
    coaches: VB_COACHES,
    stops: [
      { c: 'VSKP', arr: null, dep: '05:45', km: 0, pf: 1 },
      { c: 'BZA', arr: '10:00', dep: '10:05', km: 350, pf: 6 },
      { c: 'WL', arr: '12:18', dep: '12:20', km: 557, pf: 2 },
      { c: 'SC', arr: '14:15', dep: null, km: 699, pf: 10 },
    ],
  },

  // ─── RAJDHANI EXPRESS ──────────────────────────────────────────────
  {
    no: '12951',
    name: 'Mumbai Central – New Delhi Tejas Rajdhani',
    short: 'Mumbai Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'WR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'MMCT', arr: null, dep: '17:00', km: 0, pf: 1 },
      { c: 'BVI', arr: '17:22', dep: '17:24', km: 30, pf: 6 },
      { c: 'ST', arr: '19:43', dep: '19:48', km: 263, pf: 1 },
      { c: 'BRC', arr: '21:06', dep: '21:16', km: 393, pf: 1 },
      { c: 'RTM', arr: '00:25', dep: '00:28', km: 653, pf: 4, day: 2 },
      { c: 'KOTA', arr: '03:15', dep: '03:20', km: 920, pf: 1, day: 2 },
      { c: 'NDLS', arr: '08:32', dep: null, km: 1384, pf: 3, day: 2 },
    ],
  },
  {
    no: '12952',
    name: 'New Delhi – Mumbai Central Tejas Rajdhani',
    short: 'NDLS–MMCT Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'WR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '16:55', km: 0, pf: 3 },
      { c: 'KOTA', arr: '21:30', dep: '21:40', km: 465, pf: 2 },
      { c: 'RTM', arr: '00:25', dep: '00:28', km: 732, pf: 5, day: 2 },
      { c: 'BRC', arr: '03:40', dep: '03:50', km: 992, pf: 2, day: 2 },
      { c: 'ST', arr: '05:13', dep: '05:18', km: 1122, pf: 2, day: 2 },
      { c: 'BVI', arr: '07:45', dep: '07:47', km: 1354, pf: 7, day: 2 },
      { c: 'MMCT', arr: '08:35', dep: null, km: 1384, pf: 1, day: 2 },
    ],
  },
  {
    no: '12301',
    name: 'Howrah – New Delhi Rajdhani Express',
    short: 'Howrah Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'ER',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '16:50', km: 0, pf: 9 },
      { c: 'ASN', arr: '18:59', dep: '19:01', km: 200, pf: 5 },
      { c: 'DHN', arr: '19:55', dep: '20:00', km: 259, pf: 2 },
      { c: 'GAYA', arr: '22:32', dep: '22:35', km: 458, pf: 1 },
      { c: 'DDU', arr: '00:45', dep: '00:55', km: 661, pf: 2, day: 2 },
      { c: 'PRYJ', arr: '02:43', dep: '02:45', km: 814, pf: 1, day: 2 },
      { c: 'CNB', arr: '04:50', dep: '04:55', km: 1008, pf: 3, day: 2 },
      { c: 'NDLS', arr: '10:05', dep: null, km: 1448, pf: 1, day: 2 },
    ],
  },
  {
    no: '12431',
    name: 'Thiruvananthapuram – Nizamuddin Rajdhani',
    short: 'TVC–NZM Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'NR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'TVC', arr: null, dep: '19:15', km: 0, pf: 1 },
      { c: 'ERS', arr: '22:30', dep: '22:35', km: 220, pf: 2 },
      { c: 'CLT', arr: '01:55', dep: '02:00', km: 414, pf: 1, day: 2 },
      { c: 'MAQ', arr: '05:10', dep: '05:15', km: 635, pf: 1, day: 2 },
      { c: 'MAO', arr: '10:05', dep: '10:15', km: 985, pf: 1, day: 2 },
      { c: 'RN', arr: '13:35', dep: '13:40', km: 1221, pf: 1, day: 2 },
      { c: 'PNVL', arr: '18:00', dep: '18:05', km: 1581, pf: 5, day: 2 },
      { c: 'ST', arr: '22:45', dep: '22:50', km: 1844, pf: 2, day: 2 },
      { c: 'BRC', arr: '00:20', dep: '00:30', km: 1974, pf: 1, day: 3 },
      { c: 'KOTA', arr: '06:50', dep: '07:00', km: 2501, pf: 1, day: 3 },
      { c: 'NZM', arr: '12:30', dep: null, km: 2959, pf: 4, day: 3 },
    ],
  },
  {
    no: '12423',
    name: 'Dibrugarh – New Delhi Rajdhani Express',
    short: 'Dibrugarh Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'NR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'DBRT', arr: null, dep: '20:55', km: 0, pf: 1 },
      { c: 'GHY', arr: '06:35', dep: '06:50', km: 556, pf: 1, day: 2 },
      { c: 'NJP', arr: '13:20', dep: '13:30', km: 963, pf: 2, day: 2 },
      { c: 'KNE', arr: '14:35', dep: '14:37', km: 1050, pf: 1, day: 2 },
      { c: 'BJU', arr: '19:45', dep: '19:55', km: 1344, pf: 4, day: 2 },
      { c: 'PNBE', arr: '21:55', dep: '22:05', km: 1456, pf: 3, day: 2 },
      { c: 'DDU', arr: '01:05', dep: '01:15', km: 1668, pf: 3, day: 3 },
      { c: 'PRYJ', arr: '03:00', dep: '03:05', km: 1821, pf: 2, day: 3 },
      { c: 'CNB', arr: '05:05', dep: '05:10', km: 2015, pf: 1, day: 3 },
      { c: 'NDLS', arr: '10:30', dep: null, km: 2455, pf: 12, day: 3 },
    ],
  },
  {
    no: '22691',
    name: 'KSR Bengaluru – Hazrat Nizamuddin Rajdhani',
    short: 'Bengaluru Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'SWR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'SBC', arr: null, dep: '20:00', km: 0, pf: 1 },
      { c: 'DMM', arr: '22:28', dep: '22:30', km: 179, pf: 1 },
      { c: 'GTL', arr: '00:15', dep: '00:20', km: 279, pf: 1, day: 2 },
      { c: 'SC', arr: '07:10', dep: '07:20', km: 713, pf: 10, day: 2 },
      { c: 'BPQ', arr: '12:40', dep: '12:45', km: 1083, pf: 2, day: 2 },
      { c: 'NGP', arr: '15:00', dep: '15:05', km: 1294, pf: 1, day: 2 },
      { c: 'BPL', arr: '20:50', dep: '21:00', km: 1684, pf: 1, day: 2 },
      { c: 'VGLJ', arr: '00:12', dep: '00:20', km: 1975, pf: 3, day: 3 },
      { c: 'NZM', arr: '05:30', dep: null, km: 2380, pf: 5, day: 3 },
    ],
  },
  {
    no: '12433',
    name: 'Chennai Central – Nizamuddin Rajdhani',
    short: 'Chennai Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'NR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'MAS', arr: null, dep: '06:05', km: 0, pf: 6 },
      { c: 'BZA', arr: '11:45', dep: '11:55', km: 431, pf: 6 },
      { c: 'WL', arr: '14:25', dep: '14:27', km: 638, pf: 1 },
      { c: 'BPQ', arr: '17:50', dep: '17:55', km: 882, pf: 1 },
      { c: 'NGP', arr: '20:25', dep: '20:30', km: 1093, pf: 2 },
      { c: 'BPL', arr: '01:55', dep: '02:05', km: 1483, pf: 2, day: 2 },
      { c: 'VGLJ', arr: '05:10', dep: '05:18', km: 1774, pf: 1, day: 2 },
      { c: 'GWL', arr: '06:22', dep: '06:24', km: 1872, pf: 1, day: 2 },
      { c: 'AGC', arr: '07:53', dep: '07:55', km: 1990, pf: 2, day: 2 },
      { c: 'NZM', arr: '10:30', dep: null, km: 2175, pf: 6, day: 2 },
    ],
  },

  // ─── SHATABDI EXPRESS ──────────────────────────────────────────────
  {
    no: '12002',
    name: 'New Delhi – Rani Kamalapati Shatabdi Express',
    short: 'Bhopal Shatabdi',
    cat: 'shatabdi',
    loco: 'WAP-5',
    max: 150,
    zone: 'NR',
    coaches: SHAT_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '06:00', km: 0, pf: 1 },
      { c: 'MTJ', arr: '07:19', dep: '07:21', km: 141, pf: 1 },
      { c: 'AGC', arr: '07:50', dep: '07:55', km: 195, pf: 1 },
      { c: 'GWL', arr: '09:20', dep: '09:25', km: 313, pf: 1 },
      { c: 'VGLJ', arr: '10:45', dep: '10:53', km: 411, pf: 1 },
      { c: 'BPL', arr: '14:07', dep: '14:15', km: 702, pf: 1 },
      { c: 'RKMP', arr: '14:40', dep: null, km: 708, pf: 1 },
    ],
  },
  {
    no: '12004',
    name: 'New Delhi – Lucknow Swarna Shatabdi',
    short: 'Lucknow Shatabdi',
    cat: 'shatabdi',
    loco: 'WAP-5',
    max: 130,
    zone: 'NR',
    coaches: SHAT_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '06:10', km: 0, pf: 1 },
      { c: 'GZB', arr: '06:40', dep: '06:42', km: 25, pf: 3 },
      { c: 'ALJN', arr: '07:45', dep: '07:47', km: 130, pf: 2 },
      { c: 'TDL', arr: '08:30', dep: '08:32', km: 204, pf: 3 },
      { c: 'ETW', arr: '09:26', dep: '09:28', km: 296, pf: 2 },
      { c: 'CNB', arr: '11:20', dep: '11:25', km: 440, pf: 1 },
      { c: 'LKO', arr: '12:55', dep: null, km: 513, pf: 3 },
    ],
  },
  {
    no: '12009',
    name: 'Mumbai Central – Ahmedabad Shatabdi Express',
    short: 'Ahmedabad Shatabdi',
    cat: 'shatabdi',
    loco: 'WAP-5',
    max: 130,
    days: [1, 2, 3, 4, 5, 6],
    zone: 'WR',
    coaches: SHAT_COACHES,
    stops: [
      { c: 'MMCT', arr: null, dep: '06:20', km: 0, pf: 2 },
      { c: 'BVI', arr: '06:45', dep: '06:47', km: 30, pf: 4 },
      { c: 'VAPI', arr: '08:32', dep: '08:34', km: 168, pf: 1 },
      { c: 'ST', arr: '09:42', dep: '09:47', km: 263, pf: 1 },
      { c: 'BRC', arr: '11:13', dep: '11:18', km: 393, pf: 1 },
      { c: 'ADI', arr: '12:45', dep: null, km: 493, pf: 1 },
    ],
  },
  {
    no: '12017',
    name: 'New Delhi – Dehradun Shatabdi Express',
    short: 'Dehradun Shatabdi',
    cat: 'shatabdi',
    loco: 'WAP-5',
    max: 130,
    zone: 'NR',
    coaches: SHAT_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '06:45', km: 0, pf: 4 },
      { c: 'GZB', arr: '07:17', dep: '07:19', km: 25, pf: 1 },
      { c: 'MTC', arr: '07:57', dep: '07:59', km: 72, pf: 1 },
      { c: 'HW', arr: '11:30', dep: '11:35', km: 257, pf: 1 },
      { c: 'DDN', arr: '12:55', dep: null, km: 315, pf: 1 },
    ],
  },
  {
    no: '12019',
    name: 'Howrah – Ranchi Shatabdi Express',
    short: 'Ranchi Shatabdi',
    cat: 'shatabdi',
    loco: 'WAP-7',
    max: 130,
    days: [1, 2, 3, 4, 5, 6],
    zone: 'ER',
    coaches: SHAT_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '06:05', km: 0, pf: 8 },
      { c: 'BWN', arr: '07:05', dep: '07:07', km: 95, pf: 1 },
      { c: 'ASN', arr: '08:23', dep: '08:25', km: 200, pf: 4 },
      { c: 'DHN', arr: '09:15', dep: '09:20', km: 259, pf: 1 },
      { c: 'RNC', arr: '13:15', dep: null, km: 431, pf: 1 },
    ],
  },

  // ─── EXPRESS / SUPERFAST (Including 11265 featured in inspiration!) ─
  {
    no: '11265',
    name: 'Jabalpur – Ambikapur Express',
    short: 'JBP–ABKP Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 110,
    zone: 'WCR',
    pantry: false,
    coaches: ['SLR', 'GEN', 'GEN', 'S1', 'S2', 'S3', 'S4', 'S5', 'C1', 'D1', 'D2', 'GEN', 'SLR'],
    stops: [
      { c: 'JBP', arr: null, dep: '13:00', km: 0, pf: 4 },
      { c: 'MML', arr: '13:08', dep: '13:10', km: 4, pf: 2 },
      { c: 'KTE', arr: '14:20', dep: '14:25', km: 91, pf: 2 },
      { c: 'SDL', arr: '16:42', dep: '16:47', km: 214, pf: 1 },
      { c: 'APR', arr: '17:32', dep: '17:42', km: 256, pf: 1 },
      { c: 'BRH', arr: '19:38', dep: '19:43', km: 353, pf: 1 },
      { c: 'ABKP', arr: '21:55', dep: null, km: 429, pf: 1 },
    ],
  },
  {
    no: '12627',
    name: 'Karnataka Express (SBC–NDLS)',
    short: 'Karnataka Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'SWR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'SBC', arr: null, dep: '19:20', km: 0, pf: 1 },
      { c: 'YPR', arr: '19:34', dep: '19:36', km: 6, pf: 4 },
      { c: 'DMM', arr: '22:45', dep: '22:50', km: 179, pf: 1 },
      { c: 'GTL', arr: '00:55', dep: '01:00', km: 279, pf: 4, day: 2 },
      { c: 'SUR', arr: '07:50', dep: '08:00', km: 688, pf: 1, day: 2 },
      { c: 'BSL', arr: '16:10', dep: '16:15', km: 1126, pf: 4, day: 2 },
      { c: 'ET', arr: '20:40', dep: '20:50', km: 1435, pf: 2, day: 2 },
      { c: 'BPL', arr: '22:25', dep: '22:35', km: 1527, pf: 2, day: 2 },
      { c: 'VGLJ', arr: '02:30', dep: '02:38', km: 1818, pf: 3, day: 3 },
      { c: 'GWL', arr: '03:58', dep: '04:00', km: 1916, pf: 2, day: 3 },
      { c: 'AGC', arr: '05:45', dep: '05:50', km: 2034, pf: 2, day: 3 },
      { c: 'NDLS', arr: '09:00', dep: null, km: 2229, pf: 4, day: 3 },
    ],
  },
  {
    no: '12622',
    name: 'Tamil Nadu Express (NDLS–MAS)',
    short: 'Tamil Nadu Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'SR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '21:05', km: 0, pf: 3 },
      { c: 'AGC', arr: '23:25', dep: '23:27', km: 195, pf: 3 },
      { c: 'GWL', arr: '01:02', dep: '01:04', km: 313, pf: 1, day: 2 },
      { c: 'VGLJ', arr: '02:38', dep: '02:46', km: 411, pf: 2, day: 2 },
      { c: 'BPL', arr: '06:45', dep: '06:55', km: 702, pf: 1, day: 2 },
      { c: 'ET', arr: '08:25', dep: '08:30', km: 794, pf: 1, day: 2 },
      { c: 'NGP', arr: '13:05', dep: '13:10', km: 1092, pf: 2, day: 2 },
      { c: 'BPQ', arr: '16:25', dep: '16:30', km: 1303, pf: 2, day: 2 },
      { c: 'WL', arr: '19:45', dep: '19:47', km: 1547, pf: 1, day: 2 },
      { c: 'BZA', arr: '23:10', dep: '23:20', km: 1754, pf: 1, day: 2 },
      { c: 'MAS', arr: '06:15', dep: null, km: 2185, pf: 5, day: 3 },
    ],
  },
  {
    no: '12839',
    name: 'Howrah – Chennai Central Superfast Mail',
    short: 'Howrah–Chennai Mail',
    cat: 'express',
    loco: 'WAP-7',
    max: 110,
    zone: 'SER',
    coaches: EXP_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '23:55', km: 0, pf: 21 },
      { c: 'KGP', arr: '01:35', dep: '01:40', km: 116, pf: 3, day: 2 },
      { c: 'BBS', arr: '06:20', dep: '06:25', km: 437, pf: 1, day: 2 },
      { c: 'VSKP', arr: '13:00', dep: '13:20', km: 880, pf: 1, day: 2 },
      { c: 'BZA', arr: '19:40', dep: '19:50', km: 1230, pf: 6, day: 2 },
      { c: 'MAS', arr: '03:15', dep: null, km: 1661, pf: 4, day: 3 },
    ],
  },
  {
    no: '12801',
    name: 'Purushottam Express (PURI–NDLS)',
    short: 'Purushottam Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'ECoR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'PURI', arr: null, dep: '21:55', km: 0, pf: 1 },
      { c: 'BBS', arr: '23:05', dep: '23:10', km: 62, pf: 2 },
      { c: 'TATA', arr: '06:25', dep: '06:35', km: 511, pf: 3, day: 2 },
      { c: 'GAYA', arr: '13:45', dep: '13:50', km: 865, pf: 2, day: 2 },
      { c: 'DDU', arr: '16:50', dep: '17:00', km: 1068, pf: 1, day: 2 },
      { c: 'PRYJ', arr: '19:20', dep: '19:25', km: 1221, pf: 3, day: 2 },
      { c: 'CNB', arr: '21:55', dep: '22:00', km: 1415, pf: 4, day: 2 },
      { c: 'NDLS', arr: '04:00', dep: null, km: 1855, pf: 5, day: 3 },
    ],
  },
  {
    no: '12137',
    name: 'Punjab Mail (CSMT–NDLS–ASR)',
    short: 'Punjab Mail',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'CR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'CSMT', arr: null, dep: '19:35', km: 0, pf: 14 },
      { c: 'DR', arr: '19:50', dep: '19:52', km: 9, pf: 6 },
      { c: 'KYN', arr: '20:30', dep: '20:35', km: 54, pf: 5 },
      { c: 'NK', arr: '23:10', dep: '23:15', km: 188, pf: 2 },
      { c: 'BSL', arr: '02:35', dep: '02:40', km: 445, pf: 3, day: 2 },
      { c: 'ET', arr: '07:40', dep: '07:50', km: 754, pf: 1, day: 2 },
      { c: 'BPL', arr: '09:30', dep: '09:35', km: 846, pf: 1, day: 2 },
      { c: 'VGLJ', arr: '14:15', dep: '14:23', km: 1137, pf: 1, day: 2 },
      { c: 'GWL', arr: '15:50', dep: '15:52', km: 1235, pf: 1, day: 2 },
      { c: 'AGC', arr: '17:50', dep: '17:55', km: 1353, pf: 2, day: 2 },
      { c: 'NDLS', arr: '21:25', dep: '21:40', km: 1548, pf: 9, day: 2 },
      { c: 'UMB', arr: '01:20', dep: '01:25', km: 1746, pf: 2, day: 3 },
      { c: 'LDH', arr: '03:15', dep: '03:20', km: 1859, pf: 1, day: 3 },
      { c: 'ASR', arr: '05:45', dep: null, km: 1995, pf: 2, day: 3 },
    ],
  },
  {
    no: '12903',
    name: 'Golden Temple Mail (MMCT–ASR)',
    short: 'Golden Temple Mail',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'WR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'MMCT', arr: null, dep: '18:45', km: 0, pf: 4 },
      { c: 'ST', arr: '22:00', dep: '22:05', km: 263, pf: 1 },
      { c: 'BRC', arr: '23:40', dep: '23:50', km: 393, pf: 2 },
      { c: 'RTM', arr: '03:40', dep: '03:45', km: 653, pf: 4, day: 2 },
      { c: 'KOTA', arr: '07:10', dep: '07:20', km: 920, pf: 1, day: 2 },
      { c: 'MTJ', arr: '11:35', dep: '11:40', km: 1243, pf: 2, day: 2 },
      { c: 'NZM', arr: '13:50', dep: '14:05', km: 1378, pf: 3, day: 2 },
      { c: 'UMB', arr: '17:55', dep: '18:00', km: 1581, pf: 1, day: 2 },
      { c: 'LDH', arr: '20:45', dep: '20:55', km: 1694, pf: 2, day: 2 },
      { c: 'ASR', arr: '23:45', dep: null, km: 1830, pf: 1, day: 2 },
    ],
  },
  {
    no: '12723',
    name: 'Telangana Express (HYB–NDLS)',
    short: 'Telangana Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'SCR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'HYB', arr: null, dep: '06:00', km: 0, pf: 1 },
      { c: 'SC', arr: '06:20', dep: '06:25', km: 10, pf: 2 },
      { c: 'BPQ', arr: '12:25', dep: '12:30', km: 380, pf: 1 },
      { c: 'NGP', arr: '15:30', dep: '15:35', km: 591, pf: 1 },
      { c: 'BPL', arr: '21:55', dep: '22:00', km: 981, pf: 2 },
      { c: 'VGLJ', arr: '01:22', dep: '01:30', km: 1272, pf: 2, day: 2 },
      { c: 'AGC', arr: '04:20', dep: '04:25', km: 1488, pf: 1, day: 2 },
      { c: 'NDLS', arr: '07:40', dep: null, km: 1683, pf: 10, day: 2 },
    ],
  },
  {
    no: '12555',
    name: 'Gorakhdham Superfast Express',
    short: 'Gorakhdham Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'NER',
    coaches: EXP_COACHES,
    stops: [
      { c: 'GKP', arr: null, dep: '16:35', km: 0, pf: 1 },
      { c: 'LKO', arr: '21:25', dep: '21:35', km: 277, pf: 5 },
      { c: 'CNB', arr: '23:18', dep: '23:23', km: 350, pf: 2 },
      { c: 'ETW', arr: '01:02', dep: '01:04', km: 494, pf: 1, day: 2 },
      { c: 'ALJN', arr: '03:20', dep: '03:22', km: 660, pf: 1, day: 2 },
      { c: 'GZB', arr: '04:55', dep: '04:57', km: 765, pf: 2, day: 2 },
      { c: 'NDLS', arr: '05:45', dep: null, km: 790, pf: 8, day: 2 },
    ],
  },
  {
    no: '12779',
    name: 'Goa Express (MAO–NZM)',
    short: 'Goa Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 110,
    zone: 'SWR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'MAO', arr: null, dep: '15:05', km: 0, pf: 1 },
      { c: 'UBL', arr: '21:10', dep: '21:20', km: 194, pf: 1 },
      { c: 'PUNE', arr: '04:05', dep: '04:15', km: 718, pf: 3, day: 2 },
      { c: 'BSL', arr: '12:55', dep: '13:00', km: 1150, pf: 4, day: 2 },
      { c: 'BPL', arr: '19:40', dep: '19:45', km: 1551, pf: 1, day: 2 },
      { c: 'VGLJ', arr: '23:40', dep: '23:48', km: 1842, pf: 1, day: 2 },
      { c: 'AGC', arr: '03:15', dep: '03:20', km: 2058, pf: 2, day: 3 },
      { c: 'NZM', arr: '06:25', dep: null, km: 2246, pf: 5, day: 3 },
    ],
  },
  {
    no: '12957',
    name: 'Swarna Jayanti Rajdhani (ADI–NDLS)',
    short: 'ADI–NDLS Rajdhani',
    cat: 'rajdhani',
    loco: 'WAP-7',
    max: 130,
    zone: 'WR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'ADI', arr: null, dep: '18:45', km: 0, pf: 1 },
      { c: 'AII', arr: '01:05', dep: '01:15', km: 492, pf: 1, day: 2 },
      { c: 'JP', arr: '03:00', dep: '03:10', km: 626, pf: 1, day: 2 },
      { c: 'NDLS', arr: '07:30', dep: null, km: 934, pf: 14, day: 2 },
    ],
  },
  {
    no: '12429',
    name: 'Lucknow – New Delhi AC Express',
    short: 'LKO–NDLS AC Exp',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'NR',
    coaches: RAJ_COACHES,
    stops: [
      { c: 'LKO', arr: null, dep: '23:30', km: 0, pf: 1 },
      { c: 'BE', arr: '03:00', dep: '03:02', km: 235, pf: 1, day: 2 },
      { c: 'MB', arr: '04:30', dep: '04:38', km: 325, pf: 2, day: 2 },
      { c: 'GZB', arr: '06:48', dep: '06:50', km: 468, pf: 3, day: 2 },
      { c: 'NDLS', arr: '07:30', dep: null, km: 493, pf: 2, day: 2 },
    ],
  },
  {
    no: '12859',
    name: 'Gitanjali Express (CSMT–HWH)',
    short: 'Gitanjali Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'CR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'CSMT', arr: null, dep: '06:00', km: 0, pf: 15 },
      { c: 'KYN', arr: '06:52', dep: '06:55', km: 54, pf: 4 },
      { c: 'NK', arr: '09:30', dep: '09:35', km: 188, pf: 1 },
      { c: 'BSL', arr: '12:55', dep: '13:00', km: 445, pf: 4 },
      { c: 'NGP', arr: '18:55', dep: '19:00', km: 837, pf: 2 },
      { c: 'R', arr: '23:40', dep: '23:45', km: 1138, pf: 1 },
      { c: 'BSP', arr: '01:30', dep: '01:40', km: 1249, pf: 1, day: 2 },
      { c: 'TATA', arr: '08:15', dep: '08:25', km: 1718, pf: 2, day: 2 },
      { c: 'KGP', arr: '10:30', dep: '10:35', km: 1852, pf: 1, day: 2 },
      { c: 'HWH', arr: '12:30', dep: null, km: 1968, pf: 22, day: 2 },
    ],
  },
  {
    no: '12915',
    name: 'Ashram Express (ADI–NDLS)',
    short: 'Ashram Express',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'WR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'ADI', arr: null, dep: '19:35', km: 0, pf: 4 },
      { c: 'AII', arr: '02:20', dep: '02:30', km: 492, pf: 2, day: 2 },
      { c: 'JP', arr: '04:20', dep: '04:30', km: 626, pf: 3, day: 2 },
      { c: 'NDLS', arr: '10:00', dep: null, km: 934, pf: 16, day: 2 },
    ],
  },
  {
    no: '12445',
    name: 'Uttar Sampark Kranti (NDLS–SVDK)',
    short: 'Uttar Sampark Kranti',
    cat: 'express',
    loco: 'WAP-7',
    max: 130,
    zone: 'NR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'NDLS', arr: null, dep: '20:50', km: 0, pf: 15 },
      { c: 'UMB', arr: '23:30', dep: '23:35', km: 198, pf: 3 },
      { c: 'LDH', arr: '01:10', dep: '01:18', km: 311, pf: 1, day: 2 },
      { c: 'JAT', arr: '05:45', dep: '05:55', km: 577, pf: 2, day: 2 },
      { c: 'SVDK', arr: '07:55', dep: null, km: 655, pf: 1, day: 2 },
    ],
  },

  // ─── PASSENGER ─────────────────────────────────────────────────────
  {
    no: '56213',
    name: 'KSR Bengaluru – Mysuru Fast Passenger',
    short: 'SBC–MYS Passenger',
    cat: 'passenger',
    loco: 'WDG-4D',
    max: 80,
    zone: 'SWR',
    pantry: false,
    coaches: PASS_COACHES,
    stops: [
      { c: 'SBC', arr: null, dep: '07:15', km: 0, pf: 8 },
      { c: 'MYS', arr: '10:35', dep: null, km: 138, pf: 4 },
    ],
  },
  {
    no: '51187',
    name: 'Bhusaval – Kalyan Passenger',
    short: 'BSL–KYN Passenger',
    cat: 'passenger',
    loco: 'WAP-7',
    max: 75,
    zone: 'CR',
    pantry: false,
    coaches: PASS_COACHES,
    stops: [
      { c: 'BSL', arr: null, dep: '06:40', km: 0, pf: 2 },
      { c: 'NK', arr: '11:55', dep: '12:00', km: 257, pf: 1 },
      { c: 'KYN', arr: '16:10', dep: null, km: 391, pf: 6 },
    ],
  },
  {
    no: '58001',
    name: 'Howrah – Puri Fast Passenger',
    short: 'HWH–PURI Passenger',
    cat: 'passenger',
    loco: 'WAP-7',
    max: 85,
    zone: 'SER',
    pantry: false,
    coaches: PASS_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '08:05', km: 0, pf: 17 },
      { c: 'KGP', arr: '10:35', dep: '10:45', km: 116, pf: 4 },
      { c: 'BBS', arr: '17:45', dep: '17:55', km: 437, pf: 3 },
      { c: 'PURI', arr: '20:10', dep: null, km: 499, pf: 4 },
    ],
  },

  // ─── SUBURBAN / EMU ────────────────────────────────────────────────
  {
    no: '90011',
    name: 'Churchgate – Virar AC Fast Local',
    short: 'Mumbai WR AC Local',
    cat: 'suburban',
    loco: 'EMU',
    max: 100,
    zone: 'WR',
    pantry: false,
    coaches: EMU_COACHES,
    stops: [
      { c: 'CCG', arr: null, dep: '09:12', km: 0, pf: 1 },
      { c: 'MMCT', arr: '09:20', dep: '09:21', km: 5, pf: 2 },
      { c: 'DR', arr: '09:30', dep: '09:31', km: 11, pf: 3 },
      { c: 'BVI', arr: '09:58', dep: '09:59', km: 34, pf: 6 },
      { c: 'VR', arr: '10:36', dep: null, km: 60, pf: 2 },
    ],
  },
  {
    no: '37211',
    name: 'Howrah – Barddhaman Main EMU Local',
    short: 'HWH–BWN Local',
    cat: 'suburban',
    loco: 'EMU',
    max: 95,
    zone: 'ER',
    pantry: false,
    coaches: EMU_COACHES,
    stops: [
      { c: 'HWH', arr: null, dep: '08:15', km: 0, pf: 3 },
      { c: 'BWN', arr: '10:25', dep: null, km: 95, pf: 5 },
    ],
  },
  {
    no: '40015',
    name: 'Chennai Beach – Tambaram Suburban EMU',
    short: 'MAS–TBM Suburban',
    cat: 'suburban',
    loco: 'EMU',
    max: 85,
    zone: 'SR',
    pantry: false,
    coaches: EMU_COACHES,
    stops: [
      { c: 'MAS', arr: null, dep: '08:40', km: 0, pf: 1 },
      { c: 'TBM', arr: '09:32', dep: null, km: 29, pf: 2 },
    ],
  },

  // ─── SPECIAL ───────────────────────────────────────────────────────
  {
    no: '02563',
    name: 'Barauni – New Delhi Clone Special',
    short: 'BJU–NDLS Clone Spl',
    cat: 'special',
    loco: 'WAP-7',
    max: 110,
    zone: 'ECR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'BJU', arr: null, dep: '07:40', km: 0, pf: 5 },
      { c: 'PNBE', arr: '10:00', dep: '10:10', km: 112, pf: 4 },
      { c: 'DDU', arr: '13:30', dep: '13:40', km: 324, pf: 3 },
      { c: 'PRYJ', arr: '15:50', dep: '15:55', km: 477, pf: 5 },
      { c: 'CNB', arr: '18:20', dep: '18:25', km: 671, pf: 7 },
      { c: 'NDLS', arr: '05:10', dep: null, km: 1111, pf: 12, day: 2 },
    ],
  },
  {
    no: '09001',
    name: 'Mumbai Central – Ahmedabad Superfast Special',
    short: 'MMCT–ADI Special',
    cat: 'special',
    loco: 'WAP-7',
    max: 110,
    zone: 'WR',
    coaches: EXP_COACHES,
    stops: [
      { c: 'MMCT', arr: null, dep: '22:15', km: 0, pf: 5 },
      { c: 'ST', arr: '02:05', dep: '02:10', km: 263, pf: 3, day: 2 },
      { c: 'BRC', arr: '04:00', dep: '04:10', km: 393, pf: 4, day: 2 },
      { c: 'ADI', arr: '06:30', dep: null, km: 493, pf: 6, day: 2 },
    ],
  },
];

export const TRAINS: TrainDef[] = RAW_TRAINS.map(buildTrain);

export const TRAIN_MAP: Map<string, TrainDef> = new Map(
  TRAINS.map((t) => [t.number, t]),
);

export function getTrain(number: string): TrainDef | undefined {
  return TRAIN_MAP.get(number.trim());
}

export function searchTrains(query: string, limit = 10): TrainDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return TRAINS.slice(0, limit);
  return TRAINS.map((t) => {
    let score = 0;
    if (t.number === q) score = 100;
    else if (t.number.startsWith(q)) score = 88;
    else if (t.number.includes(q)) score = 70;
    if (t.name.toLowerCase().includes(q)) score = Math.max(score, 62);
    if (t.shortName.toLowerCase().includes(q)) score = Math.max(score, 65);
    if (t.stops.some((s) => s.code.toLowerCase() === q || s.name.toLowerCase().includes(q))) {
      score = Math.max(score, 45);
    }
    return { t, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}

export function findTrainsBetween(fromCode: string, toCode: string, now = new Date()): BetweenTrainResult[] {
  const from = fromCode.trim().toUpperCase();
  const to = toCode.trim().toUpperCase();
  if (!from || !to || from === to) return [];

  const results: BetweenTrainResult[] = [];
  for (const train of TRAINS) {
    const i = train.stops.findIndex((s) => s.code === from);
    const j = train.stops.findIndex((s) => s.code === to);
    if (i !== -1 && j !== -1 && i < j) {
      const fromStop = train.stops[i];
      const toStop = train.stops[j];
      const dep = fromStop.depMin ?? fromStop.arrMin ?? 0;
      const arr = toStop.arrMin ?? toStop.depMin ?? dep + 60;
      results.push({
        train,
        fromStop,
        toStop,
        durationMin: Math.max(10, arr - dep),
        distanceKm: Math.max(1, toStop.distKm - fromStop.distKm),
        live: computeLiveSnapshot(train, { now }),
      });
    }
  }
  return results.sort((a, b) => (a.fromStop.depMin ?? 0) - (b.fromStop.depMin ?? 0));
}

export const SAMPLE_PNRS = [
  { pnr: '2451893640', label: '22436 Vande Bharat', desc: 'NDLS → BSB · Confirmed' },
  { pnr: '4820195732', label: '12951 Rajdhani', desc: 'MMCT → NDLS · Confirmed' },
  { pnr: '6193847205', label: '11265 JBP–ABKP Exp', desc: 'JBP → ABKP · RAC/CNF' },
  { pnr: '8340219654', label: '12002 Shatabdi', desc: 'NDLS → RKMP · Confirmed' },
];

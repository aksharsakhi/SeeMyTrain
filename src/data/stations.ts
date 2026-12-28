import type { Station } from '../types/railway';

export const STATIONS: Station[] = [
  // Northern Railway (NR / NCR)
  { code: 'NDLS', name: 'New Delhi', city: 'New Delhi', state: 'Delhi', zone: 'NR', lat: 28.6419, lng: 77.2194, platforms: 16, major: true },
  { code: 'NZM', name: 'Hazrat Nizamuddin', city: 'New Delhi', state: 'Delhi', zone: 'NR', lat: 28.5877, lng: 77.2510, platforms: 7, major: true },
  { code: 'GZB', name: 'Ghaziabad Jn', city: 'Ghaziabad', state: 'Uttar Pradesh', zone: 'NR', lat: 28.6486, lng: 77.4283, platforms: 6 },
  { code: 'CNB', name: 'Kanpur Central', city: 'Kanpur', state: 'Uttar Pradesh', zone: 'NCR', lat: 26.4539, lng: 80.3510, platforms: 10, major: true },
  { code: 'PRYJ', name: 'Prayagraj Jn', city: 'Prayagraj', state: 'Uttar Pradesh', zone: 'NCR', lat: 25.4470, lng: 81.8297, platforms: 10, major: true },
  { code: 'BSB', name: 'Varanasi Jn', city: 'Varanasi', state: 'Uttar Pradesh', zone: 'NR', lat: 25.3267, lng: 82.9866, platforms: 9, major: true },
  { code: 'LKO', name: 'Lucknow Charbagh', city: 'Lucknow', state: 'Uttar Pradesh', zone: 'NR', lat: 26.8318, lng: 80.9191, platforms: 9, major: true },
  { code: 'DDU', name: 'Pt. DD Upadhyaya Jn', city: 'Mughalsarai', state: 'Uttar Pradesh', zone: 'ECR', lat: 25.2768, lng: 83.1200, platforms: 8, major: true },
  { code: 'AGC', name: 'Agra Cantt', city: 'Agra', state: 'Uttar Pradesh', zone: 'NCR', lat: 27.1582, lng: 77.9901, platforms: 6, major: true },
  { code: 'MTJ', name: 'Mathura Jn', city: 'Mathura', state: 'Uttar Pradesh', zone: 'NCR', lat: 27.4793, lng: 77.6725, platforms: 10 },
  { code: 'GWL', name: 'Gwalior Jn', city: 'Gwalior', state: 'Madhya Pradesh', zone: 'NCR', lat: 26.2156, lng: 78.1819, platforms: 4, major: true },
  { code: 'VGLJ', name: 'Virangana Lakshmibai Jhansi', city: 'Jhansi', state: 'Uttar Pradesh', zone: 'NCR', lat: 25.4454, lng: 78.5540, platforms: 8, major: true },
  { code: 'CDG', name: 'Chandigarh Jn', city: 'Chandigarh', state: 'Chandigarh', zone: 'NR', lat: 30.7016, lng: 76.8213, platforms: 6, major: true },
  { code: 'UMB', name: 'Ambala Cantt', city: 'Ambala', state: 'Haryana', zone: 'NR', lat: 30.3389, lng: 76.8286, platforms: 7 },
  { code: 'ASR', name: 'Amritsar Jn', city: 'Amritsar', state: 'Punjab', zone: 'NR', lat: 31.6339, lng: 74.8672, platforms: 7, major: true },
  { code: 'LDH', name: 'Ludhiana Jn', city: 'Ludhiana', state: 'Punjab', zone: 'NR', lat: 30.9120, lng: 75.8475, platforms: 7 },
  { code: 'DDN', name: 'Dehradun', city: 'Dehradun', state: 'Uttarakhand', zone: 'NR', lat: 30.3127, lng: 78.0332, platforms: 5, major: true },
  { code: 'HW', name: 'Haridwar Jn', city: 'Haridwar', state: 'Uttarakhand', zone: 'NR', lat: 29.9479, lng: 78.1558, platforms: 9 },
  { code: 'JP', name: 'Jaipur Jn', city: 'Jaipur', state: 'Rajasthan', zone: 'NWR', lat: 26.9196, lng: 75.7878, platforms: 7, major: true },
  { code: 'AII', name: 'Ajmer Jn', city: 'Ajmer', state: 'Rajasthan', zone: 'NWR', lat: 26.4566, lng: 74.6378, platforms: 5 },
  { code: 'JAT', name: 'Jammu Tawi', city: 'Jammu', state: 'Jammu & Kashmir', zone: 'NR', lat: 32.7056, lng: 74.8800, platforms: 3, major: true },
  { code: 'SVDK', name: 'SMVD Katra', city: 'Katra', state: 'Jammu & Kashmir', zone: 'NR', lat: 32.9896, lng: 74.9222, platforms: 3 },
  { code: 'GKP', name: 'Gorakhpur Jn', city: 'Gorakhpur', state: 'Uttar Pradesh', zone: 'NER', lat: 26.7592, lng: 83.3818, platforms: 10, major: true },
  { code: 'MTC', name: 'Meerut City', city: 'Meerut', state: 'Uttar Pradesh', zone: 'NR', lat: 28.9835, lng: 77.6775, platforms: 4 },
  { code: 'ALJN', name: 'Aligarh Jn', city: 'Aligarh', state: 'Uttar Pradesh', zone: 'NCR', lat: 27.8902, lng: 78.0757, platforms: 7 },
  { code: 'TDL', name: 'Tundla Jn', city: 'Tundla', state: 'Uttar Pradesh', zone: 'NCR', lat: 27.2071, lng: 78.2348, platforms: 7 },
  { code: 'ETW', name: 'Etawah Jn', city: 'Etawah', state: 'Uttar Pradesh', zone: 'NCR', lat: 26.7867, lng: 79.0218, platforms: 5 },
  { code: 'MB', name: 'Moradabad Jn', city: 'Moradabad', state: 'Uttar Pradesh', zone: 'NR', lat: 28.8295, lng: 78.7747, platforms: 7 },
  { code: 'BE', name: 'Bareilly Jn', city: 'Bareilly', state: 'Uttar Pradesh', zone: 'NR', lat: 28.3446, lng: 79.4139, platforms: 4 },

  // Central & West Central Railway (CR / WCR / SECR)
  { code: 'BPL', name: 'Bhopal Jn', city: 'Bhopal', state: 'Madhya Pradesh', zone: 'WCR', lat: 23.2683, lng: 77.4126, platforms: 6, major: true },
  { code: 'RKMP', name: 'Rani Kamalapati', city: 'Bhopal', state: 'Madhya Pradesh', zone: 'WCR', lat: 23.2212, lng: 77.4394, platforms: 5, major: true },
  { code: 'ET', name: 'Itarsi Jn', city: 'Itarsi', state: 'Madhya Pradesh', zone: 'WCR', lat: 22.6156, lng: 77.7667, platforms: 7, major: true },
  { code: 'JBP', name: 'Jabalpur Jn', city: 'Jabalpur', state: 'Madhya Pradesh', zone: 'WCR', lat: 23.1656, lng: 79.9507, platforms: 6, major: true },
  { code: 'MML', name: 'Madan Mahal', city: 'Jabalpur', state: 'Madhya Pradesh', zone: 'WCR', lat: 23.1539, lng: 79.9212, platforms: 4 },
  { code: 'KTE', name: 'Katni Jn', city: 'Katni', state: 'Madhya Pradesh', zone: 'WCR', lat: 23.8315, lng: 80.3863, platforms: 5 },
  { code: 'SGRL', name: 'Singrauli', city: 'Singrauli', state: 'Madhya Pradesh', zone: 'ECR', lat: 24.1997, lng: 82.6626, platforms: 3 },
  { code: 'SDL', name: 'Shahdol', city: 'Shahdol', state: 'Madhya Pradesh', zone: 'SECR', lat: 23.3033, lng: 81.3621, platforms: 3 },
  { code: 'APR', name: 'Anuppur Jn', city: 'Anuppur', state: 'Madhya Pradesh', zone: 'SECR', lat: 23.1128, lng: 81.6908, platforms: 4 },
  { code: 'BRH', name: 'Baikunthpur Rd', city: 'Baikunthpur', state: 'Chhattisgarh', zone: 'SECR', lat: 23.2496, lng: 82.5568, platforms: 2 },
  { code: 'ABKP', name: 'Ambikapur', city: 'Ambikapur', state: 'Chhattisgarh', zone: 'SECR', lat: 23.1280, lng: 83.1955, platforms: 3, major: true },
  { code: 'NGP', name: 'Nagpur Jn', city: 'Nagpur', state: 'Maharashtra', zone: 'CR', lat: 21.1518, lng: 79.0882, platforms: 8, major: true },
  { code: 'BSP', name: 'Bilaspur Jn', city: 'Bilaspur', state: 'Chhattisgarh', zone: 'SECR', lat: 22.0545, lng: 82.1695, platforms: 8, major: true },
  { code: 'R', name: 'Raipur Jn', city: 'Raipur', state: 'Chhattisgarh', zone: 'SECR', lat: 21.2564, lng: 81.6296, platforms: 7, major: true },
  { code: 'BSL', name: 'Bhusaval Jn', city: 'Bhusaval', state: 'Maharashtra', zone: 'CR', lat: 21.0439, lng: 75.7867, platforms: 8 },
  { code: 'NK', name: 'Nashik Road', city: 'Nashik', state: 'Maharashtra', zone: 'CR', lat: 19.9469, lng: 73.8419, platforms: 4 },
  { code: 'KYN', name: 'Kalyan Jn', city: 'Kalyan', state: 'Maharashtra', zone: 'CR', lat: 19.2356, lng: 73.1305, platforms: 8 },
  { code: 'CSMT', name: 'Mumbai CSMT', city: 'Mumbai', state: 'Maharashtra', zone: 'CR', lat: 18.9398, lng: 72.8355, platforms: 18, major: true },
  { code: 'PUNE', name: 'Pune Jn', city: 'Pune', state: 'Maharashtra', zone: 'CR', lat: 18.5289, lng: 73.8744, platforms: 6, major: true },
  { code: 'SUR', name: 'Solapur', city: 'Solapur', state: 'Maharashtra', zone: 'CR', lat: 17.6698, lng: 75.8998, platforms: 5 },
  { code: 'DR', name: 'Dadar', city: 'Mumbai', state: 'Maharashtra', zone: 'CR', lat: 19.0178, lng: 72.8432, platforms: 14 },

  // Western Railway (WR)
  { code: 'MMCT', name: 'Mumbai Central', city: 'Mumbai', state: 'Maharashtra', zone: 'WR', lat: 18.9696, lng: 72.8193, platforms: 9, major: true },
  { code: 'CCG', name: 'Churchgate', city: 'Mumbai', state: 'Maharashtra', zone: 'WR', lat: 18.9355, lng: 72.8273, platforms: 4 },
  { code: 'BVI', name: 'Borivali', city: 'Mumbai', state: 'Maharashtra', zone: 'WR', lat: 19.2291, lng: 72.8573, platforms: 10 },
  { code: 'VR', name: 'Virar', city: 'Virar', state: 'Maharashtra', zone: 'WR', lat: 19.4559, lng: 72.8114, platforms: 7 },
  { code: 'ST', name: 'Surat', city: 'Surat', state: 'Gujarat', zone: 'WR', lat: 21.2049, lng: 72.8407, platforms: 4, major: true },
  { code: 'BRC', name: 'Vadodara Jn', city: 'Vadodara', state: 'Gujarat', zone: 'WR', lat: 22.3106, lng: 73.1812, platforms: 7, major: true },
  { code: 'ADI', name: 'Ahmedabad Jn', city: 'Ahmedabad', state: 'Gujarat', zone: 'WR', lat: 23.0268, lng: 72.6008, platforms: 12, major: true },
  { code: 'GNC', name: 'Gandhinagar Capital', city: 'Gandhinagar', state: 'Gujarat', zone: 'WR', lat: 23.2229, lng: 72.6295, platforms: 3 },
  { code: 'RTM', name: 'Ratlam Jn', city: 'Ratlam', state: 'Madhya Pradesh', zone: 'WR', lat: 23.3360, lng: 75.0480, platforms: 7 },
  { code: 'KOTA', name: 'Kota Jn', city: 'Kota', state: 'Rajasthan', zone: 'WCR', lat: 25.2244, lng: 75.8810, platforms: 4, major: true },
  { code: 'VAPI', name: 'Vapi', city: 'Vapi', state: 'Gujarat', zone: 'WR', lat: 20.3712, lng: 72.9078, platforms: 3 },

  // Eastern, South Eastern & Northeast (ER / ECR / SER / NFR)
  { code: 'HWH', name: 'Howrah Jn', city: 'Kolkata', state: 'West Bengal', zone: 'ER', lat: 22.5839, lng: 88.3426, platforms: 23, major: true },
  { code: 'SDAH', name: 'Sealdah', city: 'Kolkata', state: 'West Bengal', zone: 'ER', lat: 22.5675, lng: 88.3702, platforms: 21, major: true },
  { code: 'BWN', name: 'Barddhaman Jn', city: 'Bardhaman', state: 'West Bengal', zone: 'ER', lat: 23.2498, lng: 87.8703, platforms: 8 },
  { code: 'ASN', name: 'Asansol Jn', city: 'Asansol', state: 'West Bengal', zone: 'ER', lat: 23.6914, lng: 86.9746, platforms: 7 },
  { code: 'DHN', name: 'Dhanbad Jn', city: 'Dhanbad', state: 'Jharkhand', zone: 'ECR', lat: 23.7913, lng: 86.4285, platforms: 8 },
  { code: 'GAYA', name: 'Gaya Jn', city: 'Gaya', state: 'Bihar', zone: 'ECR', lat: 24.8035, lng: 84.9990, platforms: 9 },
  { code: 'PNBE', name: 'Patna Jn', city: 'Patna', state: 'Bihar', zone: 'ECR', lat: 25.6030, lng: 85.1375, platforms: 10, major: true },
  { code: 'BJU', name: 'Barauni Jn', city: 'Barauni', state: 'Bihar', zone: 'ECR', lat: 25.4757, lng: 85.9786, platforms: 9 },
  { code: 'RNC', name: 'Ranchi Jn', city: 'Ranchi', state: 'Jharkhand', zone: 'SER', lat: 23.3484, lng: 85.3347, platforms: 5, major: true },
  { code: 'TATA', name: 'Tatanagar Jn', city: 'Jamshedpur', state: 'Jharkhand', zone: 'SER', lat: 22.7689, lng: 86.1973, platforms: 5 },
  { code: 'KGP', name: 'Kharagpur Jn', city: 'Kharagpur', state: 'West Bengal', zone: 'SER', lat: 22.3396, lng: 87.3266, platforms: 12 },
  { code: 'BBS', name: 'Bhubaneswar', city: 'Bhubaneswar', state: 'Odisha', zone: 'ECoR', lat: 20.2669, lng: 85.8434, platforms: 6, major: true },
  { code: 'PURI', name: 'Puri', city: 'Puri', state: 'Odisha', zone: 'ECoR', lat: 19.8077, lng: 85.8380, platforms: 8, major: true },
  { code: 'NJP', name: 'New Jalpaiguri', city: 'Siliguri', state: 'West Bengal', zone: 'NFR', lat: 26.6844, lng: 88.4426, platforms: 8, major: true },
  { code: 'GHY', name: 'Guwahati', city: 'Guwahati', state: 'Assam', zone: 'NFR', lat: 26.1818, lng: 91.7510, platforms: 7, major: true },
  { code: 'DBRT', name: 'Dibrugarh Town', city: 'Dibrugarh', state: 'Assam', zone: 'NFR', lat: 27.4821, lng: 94.9163, platforms: 3, major: true },
  { code: 'KNE', name: 'Kishanganj', city: 'Kishanganj', state: 'Bihar', zone: 'NFR', lat: 26.1021, lng: 87.9436, platforms: 3 },
  { code: 'MLDT', name: 'Malda Town', city: 'Malda', state: 'West Bengal', zone: 'ER', lat: 25.0085, lng: 88.1419, platforms: 7 },
  { code: 'VSKP', name: 'Visakhapatnam', city: 'Visakhapatnam', state: 'Andhra Pradesh', zone: 'ECoR', lat: 17.7219, lng: 83.2896, platforms: 8, major: true },

  // Southern, South Central & Konkan (SR / SCR / SWR / KR)
  { code: 'SC', name: 'Secunderabad Jn', city: 'Hyderabad', state: 'Telangana', zone: 'SCR', lat: 17.4344, lng: 78.5016, platforms: 10, major: true },
  { code: 'HYB', name: 'Hyderabad Deccan', city: 'Hyderabad', state: 'Telangana', zone: 'SCR', lat: 17.3921, lng: 78.4673, platforms: 6 },
  { code: 'WL', name: 'Warangal', city: 'Warangal', state: 'Telangana', zone: 'SCR', lat: 17.9689, lng: 79.6075, platforms: 3 },
  { code: 'BPQ', name: 'Balharshah', city: 'Ballarpur', state: 'Maharashtra', zone: 'CR', lat: 19.8390, lng: 79.3578, platforms: 5 },
  { code: 'BZA', name: 'Vijayawada Jn', city: 'Vijayawada', state: 'Andhra Pradesh', zone: 'SCR', lat: 16.5186, lng: 80.6197, platforms: 10, major: true },
  { code: 'MAS', name: 'MGR Chennai Central', city: 'Chennai', state: 'Tamil Nadu', zone: 'SR', lat: 13.0827, lng: 80.2755, platforms: 17, major: true },
  { code: 'TBM', name: 'Tambaram', city: 'Chennai', state: 'Tamil Nadu', zone: 'SR', lat: 12.9255, lng: 80.1180, platforms: 9 },
  { code: 'KPD', name: 'Katpadi Jn', city: 'Vellore', state: 'Tamil Nadu', zone: 'SR', lat: 12.9719, lng: 79.1382, platforms: 5 },
  { code: 'SBC', name: 'KSR Bengaluru City', city: 'Bengaluru', state: 'Karnataka', zone: 'SWR', lat: 12.9781, lng: 77.5697, platforms: 10, major: true },
  { code: 'YPR', name: 'Yesvantpur Jn', city: 'Bengaluru', state: 'Karnataka', zone: 'SWR', lat: 13.0235, lng: 77.5506, platforms: 6 },
  { code: 'MYS', name: 'Mysuru Jn', city: 'Mysuru', state: 'Karnataka', zone: 'SWR', lat: 12.3156, lng: 76.6458, platforms: 6, major: true },
  { code: 'UBL', name: 'SSS Hubballi Jn', city: 'Hubballi', state: 'Karnataka', zone: 'SWR', lat: 15.3490, lng: 75.1436, platforms: 8 },
  { code: 'MAO', name: 'Madgaon Jn', city: 'Margao', state: 'Goa', zone: 'KR', lat: 15.2683, lng: 73.9686, platforms: 6, major: true },
  { code: 'RN', name: 'Ratnagiri', city: 'Ratnagiri', state: 'Maharashtra', zone: 'KR', lat: 16.9937, lng: 73.3469, platforms: 3 },
  { code: 'PNVL', name: 'Panvel', city: 'Navi Mumbai', state: 'Maharashtra', zone: 'CR', lat: 18.9912, lng: 73.1211, platforms: 7 },
  { code: 'MAQ', name: 'Mangaluru Central', city: 'Mangaluru', state: 'Karnataka', zone: 'SR', lat: 12.8633, lng: 74.8427, platforms: 3 },
  { code: 'KGQ', name: 'Kasaragod', city: 'Kasaragod', state: 'Kerala', zone: 'SR', lat: 12.5020, lng: 74.9854, platforms: 3 },
  { code: 'CLT', name: 'Kozhikode', city: 'Kozhikode', state: 'Kerala', zone: 'SR', lat: 11.2468, lng: 75.7804, platforms: 4 },
  { code: 'ERS', name: 'Ernakulam Jn', city: 'Kochi', state: 'Kerala', zone: 'SR', lat: 9.9698, lng: 76.2912, platforms: 6, major: true },
  { code: 'TVC', name: 'Thiruvananthapuram Central', city: 'Thiruvananthapuram', state: 'Kerala', zone: 'SR', lat: 8.4869, lng: 76.9525, platforms: 5, major: true },
  { code: 'CBE', name: 'Coimbatore Jn', city: 'Coimbatore', state: 'Tamil Nadu', zone: 'SR', lat: 10.9967, lng: 76.9668, platforms: 6, major: true },
  { code: 'MDU', name: 'Madurai Jn', city: 'Madurai', state: 'Tamil Nadu', zone: 'SR', lat: 9.9193, lng: 78.1100, platforms: 6 },
  { code: 'GTL', name: 'Guntakal Jn', city: 'Guntakal', state: 'Andhra Pradesh', zone: 'SCR', lat: 15.1669, lng: 77.3765, platforms: 7 },
  { code: 'DMM', name: 'Dharmavaram Jn', city: 'Dharmavaram', state: 'Andhra Pradesh', zone: 'SCR', lat: 14.4126, lng: 77.7219, platforms: 4 },
];

export const STATION_MAP: Map<string, Station> = new Map(
  STATIONS.map((s) => [s.code, s]),
);

export function getStation(code: string): Station | undefined {
  return STATION_MAP.get(code.toUpperCase());
}

export function searchStations(query: string, limit = 8): Station[] {
  const q = query.trim().toLowerCase();
  if (!q) return STATIONS.filter((s) => s.major).slice(0, limit);
  return STATIONS.map((s) => {
    let score = 0;
    const code = s.code.toLowerCase();
    const name = s.name.toLowerCase();
    const city = s.city.toLowerCase();
    if (code === q) score = 100;
    else if (code.startsWith(q)) score = 80;
    else if (city.startsWith(q)) score = 70;
    else if (name.startsWith(q)) score = 60;
    else if (city.includes(q) || name.includes(q)) score = 40;
    else if (code.includes(q) || s.state.toLowerCase().includes(q)) score = 20;
    if (s.major && score > 0) score += 8;
    return { s, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s);
}

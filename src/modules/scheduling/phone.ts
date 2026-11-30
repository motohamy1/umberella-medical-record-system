export function normalizeEgyptPhone(raw: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const latin = digits.replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)));
  let national: string;
  if (latin.startsWith('0020')) national = latin.slice(4);
  else if (latin.startsWith('20')) national = latin.slice(2);
  else if (latin.startsWith('0')) national = latin.slice(1);
  else national = latin;
  if (!/^\d+$/.test(national)) return null;
  const isMobile = /^1[0125]\d{8}$/.test(national);
  const isLandline = /^[2-9]\d{7,8}$/.test(national);
  if (!isMobile && !isLandline) return null;
  return `+20${national}`;
}

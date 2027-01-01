/**
 * Numbers in words, for the natural voices: small models say "128" or
 * "2.4.1" wrong as often as right. French and English; other languages are
 * left alone. Pure, tested in `spokenNumbers.test.ts`.
 */
const FR = 'zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf'.split(' ');
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
const EN = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function french(n: number): string {
  if (n < 20) return FR[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    // Seventy and ninety go on from sixty and eighty.
    const rest = t === 7 || t === 9 ? (n % 10) + 10 : n % 10;
    if (rest === 0) return t === 8 ? 'quatre-vingts' : FR_TENS[t];
    return `${FR_TENS[t]}${(rest === 1 || rest === 11) && t < 8 ? ' et ' : '-'}${FR[rest]}`;
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rest = n % 100;
    return [h > 1 ? FR[h] : '', rest === 0 && h > 1 ? 'cents' : 'cent', rest ? french(rest) : ''].filter(Boolean).join(' ');
  }
  const [unit, name] = n < 1e6 ? [1e3, 'mille'] : [1e6, 'million'];
  const big = Math.floor(n / unit);
  const head = unit === 1e3 ? (big === 1 ? 'mille' : `${french(big).replace(/(vingt|cent)s$/, '$1')} mille`) : `${french(big)} ${name}${big > 1 ? 's' : ''}`;
  return n % unit ? `${head} ${french(n % unit)}` : head;
}

function english(n: number): string {
  if (n < 20) return EN[n];
  if (n < 100) return EN_TENS[Math.floor(n / 10)] + (n % 10 ? `-${EN[n % 10]}` : '');
  const [unit, name] = n < 1000 ? [100, 'hundred'] : n < 1e6 ? [1e3, 'thousand'] : [1e6, 'million'];
  return `${english(Math.floor(n / unit))} ${name}${n % unit ? ` ${english(n % unit)}` : ''}`;
}

export function numbersInWords(text: string, lang: string): string {
  const fr = lang.toLowerCase().startsWith('fr');
  if (!fr && !lang.toLowerCase().startsWith('en')) return text;
  const say = (digits: string): string => {
    // 007, or longer than any number worth saying: one digit at a time.
    if (digits.length > 9 || /^0\d/.test(digits)) return [...digits].map((d) => (fr ? FR : EN)[Number(d)]).join(' ');
    return (fr ? french : english)(Number(digits));
  };
  return (
    text
      // 12 500 and 12,500: one number.
      .replace(/(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d.,]?\d)/g, (n) => n.replace(/\D/g, ''))
      .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d.,]?\d)/g, (n) => (fr ? n : n.replace(/,/g, '')))
      .replace(/(\d)\s?h\s?(\d{2})(?!\w)/g, fr ? '$1 heures $2' : '$1:$2')
      .replace(/(\d)\s?%/g, fr ? '$1 pour cent' : '$1 percent')
      // v2, 3Go: a letter against a number.
      .replace(/(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/g, ' ')
      // 2.4.1, 3,5: each part, and what is between.
      .replace(/\d+(?:[.,]\d+)*/g, (n) =>
        n
          .split(/([.,])/)
          .map((p) => (p === '.' ? 'point' : p === ',' ? (fr ? 'virgule' : 'point') : say(p)))
          .join(' ')
      )
      // inbox.tsx
      .replace(/(\w)\.(?=[a-z]{1,5}\b)/g, '$1 point ')
  );
}

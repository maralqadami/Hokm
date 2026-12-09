export const manxRate = 1000;
export const manxPackages = [500000, 1000000, 1500000, 2000000];
export const maxManx = Math.floor(Number.MAX_SAFE_INTEGER / manxRate);
export const withdrawalNetwork = 'TRC20';
export const tokenName = 'مُهر';

const locales = ['۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩'];
const formatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits:0 });
export const amountLabel = value => formatter.format(value);

export function wholeNumber(value) {
  if (typeof value === 'string') {
    const digits = value.trim().replace(/[۰-۹٠-٩]/g, digit => {
      return String(Math.max(...locales.map(alphabet => alphabet.indexOf(digit))));
    });
    if (!/^(?:[0-9]+|[0-9]{1,3}(?:[٬,][0-9]{3})+)$/.test(digits)) return null;
    value = Number(digits.replace(/[٬,]/g, ''));
  }
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function topupAmount(value) {
  const toman = wholeNumber(value);
  if (!toman || toman % manxRate) return null;
  if (toman <= manxPackages.at(-1) && !manxPackages.includes(toman)) return null;
  return { toman, manx:toman / manxRate };
}

export const requestNames = {
  topup:'درخواست شارژ',
  withdrawal:'درخواست برداشت',
  ticket:'تیکت پشتیبانی',
};

export const requestStatuses = {
  pending:'در انتظار بررسی',
  review:'در حال پیگیری',
  closed:'بسته‌شده',
  completed:'انجام‌شده',
};

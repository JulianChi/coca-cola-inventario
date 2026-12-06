export const INACTIVE_MESSAGE = 'Introduce valores positivos y días de operación entre 1 y 366.';
export const reorderPoint = product => Math.ceil(product.daily_demand * product.lead_days + product.safety_stock);
export const needsRestock = product => product.stock <= reorderPoint(product);

export function eoq({ D, K, C, i, days }) {
  const H = C * i / 100;
  if ([D, K, C, i, H].some(value => !Number.isFinite(value) || value <= 0) ||
      !Number.isInteger(days) || days < 1 || days > 366) return null;
  const quantity = Math.sqrt(2 * D * K / H);
  const orders = D / quantity;
  const interval = days / orders;
  const cost = orders * K + quantity * H / 2;
  if ([quantity, orders, interval, cost].some(value => !Number.isFinite(value) || value <= 0)) return null;
  return { H, quantity, orders, interval, cost };
}

export function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let content = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+@-]/.test(content)) content = "'" + content;
    return '"' + content.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n') + '\r\n';
}

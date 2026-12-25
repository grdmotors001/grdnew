// Dealer portal ke options: Admin (Dealer Master) yahin se decide karta hai ki dealer ko kya dikhega.
// Purane rights (legacy) portal_modules me key hone par dikhte hain. Baaki sab default dikhte hain,
// aur Admin untick kare to portal_modules me "hide-<key>" save hota hai (purane dealers par koi asar nahi).
export const DEALER_MENU_GROUPS = [
  ['Dashboard', [['newloan','New Loan'],['create-sale','Create Sale'],['receipt-create','Create Receipt'],['expenses-create','Shop Expense']]],
  ['Stock', [['stock','New Stock'],['old-stock','Old Rickshaw Stock'],['battery-stock','Battery Stock'],['seized-vehicles','Seized Vehicle']]],
  ['Pending / Loan', [['balance-pending','Balance Pending'],['loan-status','Loan Status']]],
  ['All Sale', [['invoices','Tax Invoice'],['old-rickshaw-sales','Old Rickshaw Sale'],['battery-sales','Battery Sale'],['challans','Delivery Challan'],['incentive','Incentive Record']]],
  ['Battery Adjustment', [['battery-withdrawal','Battery Withdrawal'],['battery-swap','Battery Swap / Exchange'],['battery-addition','Battery Fit to Rickshaw']]],
  ['Bahikhata', [['cashbook','Cash Book'],['all-customers','All Customers'],['all-receipt','All Receipt'],['all-expenses','All Expenses'],['handover-create','Cash Handover'],['payments','Online Payment']]],
  ['Other', [['ledger','Ledger'],['purchases','Purchases / Customer Invoice'],['repair-receipt','Repair Payment Receipt'],['chat','Office Chat']]],
];

const LEGACY_GRANT_KEYS = ['battery-withdrawal','battery-swap','battery-addition','old-rickshaw-sales','repair-receipt'];

export function dealerModules(value) {
  return (Array.isArray(value) ? value : String(value || '').split(','))
    .map((x) => String(x).replace(/[{}"\[\]]/g, '').trim()).filter(Boolean);
}

export function dealerShows(modules, key) {
  const list = dealerModules(modules);
  return LEGACY_GRANT_KEYS.includes(key) ? list.includes(key) : !list.includes('hide-' + key);
}

export function setDealerShows(modules, key, show) {
  const set = new Set(dealerModules(modules));
  const legacy = LEGACY_GRANT_KEYS.includes(key);
  const entry = legacy ? key : 'hide-' + key;
  if (show === legacy) set.add(entry); else set.delete(entry);
  return [...set];
}

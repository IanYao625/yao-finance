const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

const accounts = [
  { id: 'bank', name: '銀行', openingBalance: 100000 },
  { id: 'cash', name: '現金', openingBalance: 3000 },
  { id: 'card', name: '信用卡', openingBalance: 0 }
];
const categories = [
  { id: 'salary', name: '月薪', kind: 'income', color: '#55d6f2' },
  { id: 'side', name: '接案', kind: 'income', color: '#9a7bff' },
  { id: 'food', name: '餐飲', kind: 'expense', color: '#ff8a5c' },
  { id: 'life', name: '生活用品', kind: 'expense', color: '#43b8a6' }
];
function tx(overrides) {
  return {
    id: Math.random().toString(36).slice(2), type: 'expense', amount: 100,
    categoryId: 'food', accountId: 'card', toAccountId: null, merchant: '', note: '',
    occurredAt: '2026-12-15T12:00:00.000Z', status: 'confirmed', source: 'manual',
    excludeFromStats: false, ...overrides
  };
}

test('transfers and excluded refunds do not count as income or expense', () => {
  const rows = [
    tx({ type: 'income', amount: 52000, categoryId: 'salary', accountId: 'bank' }),
    tx({ type: 'income', amount: 12000, categoryId: 'side', accountId: 'bank' }),
    tx({ type: 'expense', amount: 140 }),
    tx({ type: 'transfer', amount: 8920, categoryId: null, accountId: 'bank', toAccountId: 'card' }),
    tx({ type: 'income', amount: 500, categoryId: 'side', accountId: 'cash', excludeFromStats: true, note: '代墊回收' })
  ];
  const totals = L.totalsForMonth(rows, '2026-12');
  assert.equal(totals.income, 64000);
  assert.equal(totals.expense, 140);
  assert.equal(totals.balance, 63860);
});

test('pending Apple Pay expense counts immediately and is tracked separately', () => {
  const rows = [
    tx({ amount: 200 }),
    tx({ amount: 486, status: 'pending', source: 'apple_pay', merchant: '全聯' })
  ];
  const totals = L.totalsForMonth(rows, '2026-12');
  assert.equal(totals.expense, 686);
  assert.equal(totals.pendingExpense, 486);
  assert.equal(L.totalsForMonth(rows, '2026-12', { includePending: false }).expense, 200);
});

test('account balances handle card spending and card payment transfer once', () => {
  const rows = [
    tx({ type: 'income', amount: 52000, categoryId: 'salary', accountId: 'bank' }),
    tx({ amount: 8920, accountId: 'card' }),
    tx({ type: 'transfer', amount: 8920, categoryId: null, accountId: 'bank', toAccountId: 'card' }),
    tx({ type: 'transfer', amount: 2000, categoryId: null, accountId: 'bank', toAccountId: 'cash' })
  ];
  const balances = Object.fromEntries(L.accountBalances(accounts, rows).map((a) => [a.id, a.balance]));
  assert.equal(balances.bank, 141080);
  assert.equal(balances.cash, 5000);
  assert.equal(balances.card, 0);
});

test('income composition separates salary and extra income', () => {
  const rows = [
    tx({ type: 'income', amount: 52000, categoryId: 'salary', accountId: 'bank' }),
    tx({ type: 'income', amount: 12000, categoryId: 'side', accountId: 'bank' })
  ];
  const mix = L.composition(rows, categories, '2026-12', 'income');
  assert.equal(mix[0].name, '月薪');
  assert.equal(Math.round(mix[0].ratio * 100), 81);
  assert.equal(mix[1].name, '接案');
});

test('dedupe detects same merchant amount within ten minutes', () => {
  const existing = [tx({ merchant: '全聯福利中心', amount: 486, occurredAt: '2026-12-15T04:00:00.000Z', source: 'apple_pay' })];
  const candidate = tx({ merchant: '全聯 福利中心', amount: 486, occurredAt: '2026-12-15T04:06:00.000Z', source: 'apple_pay' });
  assert.equal(L.isDuplicate(candidate, existing), true);
  assert.equal(L.isDuplicate({ ...candidate, amount: 487 }, existing), false);
});

test('merchant rules and keyword guessing choose categories', () => {
  const rules = [{ merchantKey: L.normalizeMerchant('星巴克'), categoryId: 'food' }];
  assert.equal(L.guessCategoryId('星巴克', rules, categories), 'food');
  assert.equal(L.guessCategoryId('全聯福利中心', [], categories), 'life');
});

test('recurring dates advance monthly and clamp month end', () => {
  assert.equal(L.advanceMonthly('2026-01-31', 31), '2026-02-28');
  assert.equal(L.nextDueFromDay(5, new Date(2026, 11, 15)), '2027-01-05');
  assert.equal(L.daysUntil('2026-12-18', new Date(2026, 11, 15)), 3);
});

test('CSV parser handles quoted commas and Chinese headers', () => {
  const csv = '日期,類型,分類,帳戶,金額,備註\n2026/12/15,支出,餐飲,信用卡,140,"午餐, 加飲料"\n2026/12/05,收入,月薪,銀行,52000,薪水';
  const parsed = L.mapCSVRows(csv);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].type, 'expense');
  assert.equal(parsed.records[0].note, '午餐, 加飲料');
  assert.equal(parsed.records[1].categoryName, '月薪');
});

test('CSV mapper handles English headers and negative expense amounts', () => {
  const csv = 'Date,Type,Category,Account,Amount,Merchant,Note\n2026-12-15,Expense,Food,Credit Card,-486,PX Mart,Groceries';
  const parsed = L.mapCSVRows(csv);
  assert.equal(parsed.records[0].amount, 486);
  assert.equal(parsed.records[0].merchant, 'PX Mart');
});

test('CSV export escapes quotes and includes transfer account', () => {
  const rows = [tx({ type: 'transfer', amount: 1000, categoryId: null, accountId: 'bank', toAccountId: 'card', note: '繳"卡費' })];
  const csv = L.toCSV(rows, categories, accounts);
  assert.match(csv, /轉帳/);
  assert.match(csv, /繳""卡費/);
});

test('天天記帳 CSV format maps YYYYMMDD, 收/支, salary and UUID', () => {
  const csv = [
    '日期,類別,大類別,金額,幣別,帳戶,成員,標籤,備註,收支區分,上次更新,UUID,發票號碼,入帳日',
    '20261215,飲食,,140,TWD,現金,自己,,午餐,支,,uuid-expense,,',
    '20261205,薪資,,52000,TWD,現金,自己,,,收,,uuid-salary,,'
  ].join('\n');
  const parsed = L.mapCSVRows(csv);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].type, 'expense');
  assert.equal(L.dateKey(parsed.records[0].occurredAt), '2026-12-15');
  assert.equal(parsed.records[0].dedupeKey, 'import:uuid-expense');
  assert.equal(parsed.records[1].type, 'income');
  assert.equal(parsed.records[1].categoryName, '月薪');
});

test('amount calculator evaluates expressions safely', () => {
  assert.equal(L.evaluateAmountExpression('120+80'), 200);
  assert.equal(L.evaluateAmountExpression('(120+80)×2÷4'), 100);
  assert.equal(L.evaluateAmountExpression('1,000-250.5'), 749.5);
  assert.equal(L.evaluateAmountExpression('120+'), null);
  assert.equal(L.evaluateAmountExpression('120/0'), null);
  assert.equal(L.evaluateAmountExpression('alert(1)'), null);
});

test('escapeHtml prevents user text breaking markup', () => {
  assert.equal(L.escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
});

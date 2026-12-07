// Monthly/daily inputs used by the synthetic collective dashboard in browser tests.
const options = [
  {code: 'COURS_EAU', label: 'Cours d’eau', color: '#0063cb'},
  {code: 'PLAN_EAU', label: 'Plan d’eau', color: '#716043'},
  {code: 'NAPPE', label: 'Nappe', color: '#9171bc'},
  {code: 'NON_RENSEIGNEE', label: 'Origine non renseignée', color: '#666666'}
]
const drain = {code: 'DRAIN', label: 'Drain', color: '#18753c'}
const irrigation = {id: 'synthetic-irrigation', code: '2', label: 'Irrigation'}

export function dashboardOriginFixture(parameters, zoneCodes) {
  const flowType = parameters.get('flowType') || 'PRELEVEMENT'
  const isWithdrawal = flowType === 'PRELEVEMENT'
  const yearOptions = !isWithdrawal && zoneCodes.includes('DEP-47') ? [2023] : [2025, 2024]
  const requestedYear = Number(parameters.get('year'))
  const year = yearOptions.includes(requestedYear) ? requestedYear : yearOptions[0]
  const originOptions = zoneCodes.includes('DEP-47') ? [drain] : options
  const byOrigin = originOptions.map(({code}) => {
    const daily = ['COURS_EAU', 'DRAIN'].includes(code)
    const hasValue = (isWithdrawal && daily) || code === 'PLAN_EAU' || code === 'DRAIN'
    let volume = daily ? 100 : 80
    if (!isWithdrawal) volume = 25
    if (year === 2024) volume /= 2
    return {
      code,
      months: hasValue ? [{date: year + '-01-01', volume}] : [],
      days: hasValue && daily ? [{date: year + '-01-01', volume: 0}, {date: year + '-01-02', volume}] : [],
      coarsePeriods: hasValue && !daily ? [{start: year + '-01-01', end: year + '-01-31'}] : [],
      volumeWithoutMonthlyDetail: null
    }
  })
  const current = byOrigin.find(origin => origin.code === parameters.get('origin'))
    ?? [...byOrigin].sort((a, b) => (b.months[0]?.volume ?? 0) - (a.months[0]?.volume ?? 0))[0]
  const volume = current.months[0]?.volume
  const key = isWithdrawal ? 'withdrawn' : 'discharged'
  const chart = {
    key, title: isWithdrawal ? 'Volumes prélevés par sous-usage' : 'Volumes rejetés par sous-usage', unit: 'm³',
    usages: volume === undefined ? [] : [{usage: irrigation, total: volume, hasData: true}],
    months: [{month: 1, monthKey: year + '-01', shortLabel: 'Janv.', label: 'Janvier ' + year, total: volume ?? 0,
      usages: volume === undefined ? [] : [{usage: irrigation, volume, percentage: 100}]}]
  }
  return {flowType, selectedOrigin: current.code, selectedYear: year, yearOptions, originOptions, byOrigin,
    charts: {[key]: chart}}
}

// The job around the wash: customers of growing dirtiness, pay for each car, tanks that run
// dry, and a shop where the pay goes. Progress is kept in the browser between visits.
import { supply } from '../showroom/wash/supply.js'
import { tuning, defaults } from '../showroom/wash/tuning.js'

const $ = (s) => document.querySelector(s)
const KEY = 'wash-save'
// Capacity in seconds of spraying, and the price of one second.
const tanks = {
  water: { label: 'Su', unit: 'Su deposu', base: 90, price: 0.12 },
  foam: { label: 'Köpük', unit: 'Köpük bidonu', base: 40, price: 0.6 },
  dry: { label: 'Hava', unit: 'Hava tüpü', base: 50, price: 0.3 },
  // Finishing products. A new player has none and buys them when the money allows.
  tyre: { label: 'Lastik parlatıcı', unit: 'Lastik parlatıcı', base: 20, price: 1, start: 0 },
  wax: { label: 'Boya koruma', unit: 'Boya koruma', base: 25, price: 1.4, start: 0 },
  ceramic: { label: 'Seramik kaplama', unit: 'Seramik kaplama', base: 25, price: 3.6, start: 0 },
}
const larger = [1, 1.45, 2, 2.7]
const upgrades = [
  { id: 'power', label: 'Güçlü başlık', note: 'Kiri daha çabuk söker', costs: [150, 300, 600] },
  { id: 'wide', label: 'Geniş başlık', note: 'Daha geniş alanı yıkar', costs: [120, 250, 500] },
  { id: 'water', label: 'Büyük su deposu', note: 'Daha uzun su', costs: [100, 220, 450] },
  { id: 'foam', label: 'Büyük köpük bidonu', note: 'Daha uzun köpük', costs: [100, 220, 450] },
  { id: 'dry', label: 'Büyük hava tüpü', note: 'Daha uzun kurutma', costs: [100, 220, 450] },
]
const stronger = [1, 1.25, 1.5, 1.8],
  wider = [1, 1.1, 1.2, 1.32]
const lira = (amount) => '₺' + Math.round(amount)

export function setupGame(current) {
  const state = {
    money: 0,
    customer: 0,
    level: { power: 0, wide: 0, water: 0, foam: 0, dry: 0 },
    tank: {},
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    Object.assign(state, saved, { level: { ...state.level, ...saved.level } })
  } catch {
    // A broken save just means starting over.
  }
  const capacity = (id) => tanks[id].base * larger[state.level[id] ?? 0]
  for (const id in tanks)
    state.tank[id] = Math.min(capacity(id), state.tank[id] ?? tanks[id].start ?? capacity(id))
  // Each customer brings a dirtier car than the last, up to a limit.
  const grime = () => Math.min(1.7, 0.75 + 0.08 * state.customer)
  let fresh = true,
    spraying = false
  function apply() {
    tuning.dirt = defaults.dirt * stronger[state.level.power]
    tuning.brush = defaults.brush * wider[state.level.wide]
    for (const id in tanks) supply[id] = state.tank[id]
  }
  function save() {
    for (const id in tanks) state.tank[id] = supply[id]
    localStorage.setItem(KEY, JSON.stringify(state))
  }

  const hud = $('#wash-hud'),
    result = $('#wash-result'),
    shop = $('#wash-shop')
  function gauges() {
    for (const id in tanks) {
      // The three main tanks sit in the bar on top, the products on their own buttons.
      const gauge =
        hud.querySelector(`[data-tank="${id}"]`) ?? document.querySelector(`[data-product="${id}"]`)
      const share = Math.max(0, supply[id]) / capacity(id)
      gauge.style.setProperty('--level', Math.round(share * 100) + '%')
      gauge.classList.toggle('low', share < 0.2)
      gauge.classList.toggle('empty', share <= 0)
    }
    $('#wash-money span').textContent = lira(state.money)
    $('#wash-customer').textContent = 'Müşteri ' + (state.customer + 1)
  }
  function stock() {
    $('#wash-shop-money').textContent = lira(state.money)
    // One thing on sale, with its picture. level and steps draw the pips, share fills a tank
    // bar.
    const row = ({ title, note, price, enabled, buy, level, steps, share, image }) => {
      const item = document.createElement('li')
      const picture = document.createElement('img')
      picture.src = import.meta.env.BASE_URL + 'wash/shop/' + image + '.webp'
      picture.alt = ''
      picture.width = picture.height = 320
      picture.loading = 'lazy'
      const text = document.createElement('div')
      const name = document.createElement('strong')
      name.textContent = title
      const detail = document.createElement('span')
      detail.textContent = note
      text.append(name, detail)
      if (steps) {
        const pips = document.createElement('em')
        for (let i = 0; i < steps; i++) pips.append(document.createElement('i'))
        for (let i = 0; i < level; i++) pips.children[i].classList.add('on')
        text.append(pips)
      }
      if (share !== undefined) {
        const bar = document.createElement('b')
        bar.style.setProperty('--level', Math.round(share * 100) + '%')
        text.append(bar)
      }
      const button = document.createElement('button')
      button.textContent = price
      button.disabled = !enabled
      button.onclick = () => {
        buy()
        apply()
        save()
        gauges()
        stock()
      }
      item.append(picture, text, button)
      return item
    }
    $('#wash-refills').replaceChildren(
      ...Object.keys(tanks).map((id) => {
        const missing = capacity(id) - supply[id]
        const cost = Math.ceil(missing * tanks[id].price)
        const share = supply[id] / capacity(id)
        return row({
          title: tanks[id].unit,
          image: 'tank-' + id,
          note: 'Dolu: %' + Math.round(share * 100),
          share,
          // With an empty till the card still shows what a full refill costs.
          price: missing < 1 ? 'Dolu' : lira(state.money >= 1 ? Math.min(cost, state.money) : cost),
          enabled: missing >= 1 && state.money >= 1,
          buy() {
            // With too little money the tank is filled as far as the money goes.
            const paid = Math.min(cost, state.money)
            state.money -= paid
            state.tank[id] = Math.min(capacity(id), supply[id] + paid / tanks[id].price)
            supply[id] = state.tank[id]
          },
        })
      }),
    )
    $('#wash-upgrades').replaceChildren(
      ...upgrades.map(({ id, label, note, costs }) => {
        const level = state.level[id],
          cost = costs[level]
        return row({
          title: label,
          image: 'up-' + id,
          note,
          level,
          steps: costs.length,
          price: cost ? lira(cost) : 'Tam',
          enabled: Boolean(cost) && state.money >= cost,
          buy() {
            for (const tank in tanks) state.tank[tank] = supply[tank]
            const before = id in tanks ? capacity(id) : 0
            state.money -= cost
            state.level[id]++
            // A bigger tank arrives with the extra room already filled.
            if (id in tanks) state.tank[id] += capacity(id) - before
          },
        })
      }),
    )
  }
  const openShop = () => {
    stock()
    shop.showModal()
  }
  $('#wash-shop-open').onclick = $('#wash-result-shop').onclick = openShop
  $('#wash-shop-close').onclick = () => shop.close()
  shop.onclick = (event) => {
    if (event.target === shop) shop.close()
  }
  $('#wash-next-car').onclick = () => {
    state.customer++
    result.hidden = true
    save()
    gauges()
    const picker = $('#model')
    // Customers come round in the order of the catalogue, starting after the car on the floor.
    const next = picker.options[(picker.selectedIndex + 1) % picker.options.length].value
    fresh = true
    if (picker.value === next) return mounted()
    picker.value = next
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  }
  // A new car arrives dirty. A car the player comes back to keeps its progress.
  function mounted() {
    result.hidden = true
    if (!fresh) return
    fresh = false
    current()?.reset(grime())
  }
  apply()
  gauges()
  return {
    grime,
    mounted,
    show(on) {
      hud.hidden = !on
      if (!on) result.hidden = true
    },
    // Called with every state the wash reports.
    update(wash) {
      gauges()
      if (spraying && !wash.spraying) save()
      spraying = wash.spraying
      if (!wash.done) result.hidden = true
    },
    // What to tell the player instead of the usual hint, if anything.
    hint(wash) {
      if (wash.done || !wash.empty) return
      const { label, start } = tanks[wash.tool]
      return start === 0
        ? label + ' yok. Dükkândan al ya da bu adımı atlayıp işi bitir.'
        : label + ' bitti. Dükkândan doldur ya da işi bitirip parasını al.'
    },
    // The wash is over: work out the pay and show the bill.
    finish(wash, seconds) {
      const clean = Math.max(0, Math.min(1, wash.clean))
      const base = Math.min(260, 60 + 12 * state.customer)
      const quick = seconds > 0 ? Math.max(0, Math.min(1, 1 - (seconds - 150) / 300)) : 0
      const streaks = wash.foam > 0.05 ? 0.8 : 1
      // A coat on the paint and dressing on the tyres are extras the customer pays more for.
      const finish = 1 + 0.5 * (wash.shine ?? 0) + 0.15 * (wash.tyre ?? 0)
      const pay = Math.max(
        20,
        Math.round(base * clean * clean * (1 + 0.3 * quick) * streaks * finish),
      )
      const stars = clean >= 0.97 && wash.foam < 0.02 ? 3 : clean >= 0.85 ? 2 : clean >= 0.6 ? 1 : 0
      state.money += pay
      save()
      gauges()
      $('#wash-result-title').textContent = [
        'Müşteri memnun kalmadı',
        'İdare eder',
        'İyi iş',
        'Tertemiz',
      ][stars]
      $('#wash-stars').dataset.stars = stars
      $('#wash-result-clean').textContent = '%' + Math.floor(clean * 100)
      const minutes = Math.floor(seconds / 60)
      $('#wash-result-time').textContent = minutes + ':' + String(seconds % 60).padStart(2, '0')
      $('#wash-result-pay').textContent = '+' + lira(pay)
      result.hidden = false
    },
  }
}

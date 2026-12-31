/*
 * MiSK – fragment strony agencji pracy (moduł „Agencja pracy” → „Strona internetowa”).
 * Wklejka: <div data-misk-agencja="adres"></div><script src="https://pl.misk.work/agencja.js" async></script>
 * Dane z MiSK wstawiamy wyłącznie jako tekst (textContent), nigdy jako HTML. Bez ciasteczek.
 */
;(function () {
  'use strict'
  if (window.__miskAgencja) return window.__miskAgencja.scan()
  var self = document.currentScript || document.querySelector('script[src*="/agencja.js"]')
  if (!self) return
  var BASE = new URL(self.src, location.href).origin
  var DEFAULT = self.getAttribute('data-agencja') || ''
  var LANGS = { pl: 'Polski', uk: 'Українська', ru: 'Русский', en: 'English' }
  var PARTS = { opis: 'about', oferty: 'jobs', praca: 'candidate', firmy: 'company', kontakt: 'contact', jezyk: 'langs' }
  var CSS =
    ':host{display:block;font:inherit;color:inherit}*{box-sizing:border-box}' +
    '.w{container-type:inline-size;display:grid;gap:2rem;line-height:1.5}' +
    'h2,h3,p,ul,form{margin:0;padding:0}h2{font-size:1.5em;line-height:1.25}h3{font-size:1.125em;line-height:1.3}' +
    'section{display:grid;gap:.75rem}.pre{white-space:pre-line}.small{font-size:.875em}' +
    'ul{list-style:none;display:grid;gap:1rem}li{display:grid;gap:.375rem;align-content:start;justify-items:start;padding:1rem;border:1px solid #cbd5e1;border-radius:.5rem}' +
    'a{color:inherit}.row{display:flex;flex-wrap:wrap;gap:.5rem}' +
    'button{font:inherit;font-weight:600;cursor:pointer;min-height:2.75rem;padding:.5rem 1rem;border-radius:.375rem;border:1px solid var(--c);background:var(--c);color:#fff}' +
    'button.alt{background:transparent;color:inherit;border-color:#94a3b8}button:disabled{opacity:.6}' +
    'button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--c);outline-offset:2px}' +
    '.lang button{min-height:2.25rem;padding:.25rem .5rem;background:none;border:0;color:inherit;font-weight:400;text-decoration:underline}.lang button[aria-pressed=true]{font-weight:700;text-decoration:none}' +
    'form{display:grid;gap:1rem;position:relative}label{display:grid;gap:.25rem;font-size:.9375em;font-weight:500}' +
    'input,select,textarea{font:inherit;width:100%;padding:.5rem .75rem;border:1px solid #64748b;border-radius:.375rem;background:#fff;color:#0f172a}' +
    'label.ok{display:flex;gap:.5rem;align-items:flex-start;font-weight:400}label.ok input{width:auto;margin-top:.3em}' +
    '.trap{position:absolute;left:-9999px;width:1px}.msg:empty{display:none}.msg{padding:.75rem;border-radius:.375rem;background:#fef2f2;color:#991b1b}.msg.good{background:#ecfdf5;color:#065f46}' +
    '@container (min-width:36rem){form{grid-template-columns:1fr 1fr}.wide{grid-column:1/-1}.cards{grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))}}'

  var cache = {}
  function load(slug, lang) {
    var k = slug + '|' + lang
    if (!cache[k])
      cache[k] = fetch(BASE + '/api/public/agencja-pracy/' + encodeURIComponent(slug) + '?wstawka=1&lang=' + lang, {
        credentials: 'omit',
      })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status)
          return r.json()
        })
        .catch(function (e) {
          delete cache[k]
          throw e
        })
    return cache[k]
  }
  function langOf(el) {
    var l = (el.getAttribute('data-jezyk') || document.documentElement.lang || 'pl').slice(0, 2).toLowerCase()
    if (l === 'ua') l = 'uk'
    return LANGS[l] ? l : 'pl'
  }
  /** h('p', {class:'x'}, 'tekst', dziecko…) – teksty zawsze jako tekst */
  function h(tag, attrs) {
    var e = document.createElement(tag)
    for (var k in attrs || {})
      if (typeof attrs[k] === 'function') e.addEventListener(k, attrs[k])
      else if (attrs[k] === true) e.setAttribute(k, '')
      else if (attrs[k] !== false && attrs[k] != null) e.setAttribute(k, attrs[k])
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.append(arguments[i])
    return e
  }
  var tel = function (v) {
    return 'tel:' + v.replace(/[^\d+]/g, '')
  }
  var wa = function (v) {
    return 'https://wa.me/' + v.replace(/\D/g, '')
  }

  function forms(slug, d, kinds) {
    var t = d.widget.texts
    var kind = kinds[0]
    var box = h('section', { part: 'formularz' })
    var pick = ''
    function field(label, control, wide) {
      return h('label', wide ? { class: 'wide' } : {}, h('span', {}, label), control)
    }
    function input(name, o) {
      return h('input', Object.assign({ name: name, maxlength: 200 }, o))
    }
    function select(name, options) {
      var s = h('select', { name: name })
      options.forEach(function (o) {
        s.append(h('option', { value: o[0] }, o[1]))
      })
      return s
    }
    function draw() {
      box.textContent = ''
      if (kinds.length > 1)
        box.append(
          h.apply(
            null,
            ['div', { class: 'row' }].concat(
              kinds.map(function (k) {
                return h(
                  'button',
                  {
                    type: 'button',
                    class: k === kind ? '' : 'alt',
                    'aria-pressed': String(k === kind),
                    click: function () {
                      kind = k
                      draw()
                    },
                  },
                  k === 'candidate' ? t.seek : t.hire,
                )
              }),
            ),
          ),
        )
      else box.append(h('h2', {}, kind === 'candidate' ? t.seek : t.hire))
      var msg = h('p', { class: 'msg wide', role: 'status' })
      var send = h('button', { type: 'submit' }, t.send)
      var jobs = select(
        'job_id',
        [['', t.anyJob]].concat(
          d.jobs.map(function (j) {
            return [j.id, [j.title, j.city].filter(Boolean).join(', ')]
          }),
        ),
      )
      jobs.value = pick
      var f = h(
        'form',
        {
          submit: function (e) {
            e.preventDefault()
            var b = {}
            new FormData(f).forEach(function (v, k) {
              b[k] = v
            })
            b.kind = kind
            b.consent = b.consent === 'on'
            send.disabled = true
            msg.textContent = ''
            // text/plain: przeglądarka nie musi pytać serwera o zgodę przed wysłaniem (CORS)
            fetch(BASE + '/api/public/agencja-pracy/' + encodeURIComponent(slug), {
              method: 'POST',
              credentials: 'omit',
              headers: { 'Content-Type': 'text/plain' },
              body: JSON.stringify(b),
            })
              .then(
                function (r) {
                  return r.ok ? 'thanks' : r.status === 429 ? 'limit' : r.status === 400 ? 'required' : 'failed'
                },
                function () {
                  return 'failed'
                },
              )
              .then(function (s) {
                send.disabled = false
                msg.className = 'msg wide' + (s === 'thanks' ? ' good' : '')
                msg.textContent = t[s]
                if (s === 'thanks') f.reset()
              })
          },
        },
        kind === 'company' && field(t.company, input('company', { required: true, autocomplete: 'organization' })),
        field(t.name, input('name', { required: true, autocomplete: 'name' })),
        field(t.phone, input('phone', { type: 'tel', required: true, maxlength: 40, autocomplete: 'tel' })),
        field(t.email, input('email', { type: 'email', autocomplete: 'email' })),
        kind === 'candidate' &&
          field(
            t.via,
            select('contact_via', [
              ['phone', t.call],
              ['whatsapp', 'WhatsApp'],
              ['viber', 'Viber'],
              ['telegram', 'Telegram'],
            ]),
          ),
        kind === 'candidate' && field(t.job, jobs),
        kind === 'candidate' &&
          field(
            t.citizenship,
            select(
              'citizenship',
              [['', t.choose]].concat(
                d.widget.countries.map(function (c) {
                  return [c.code, c.name]
                }),
              ),
            ),
          ),
        kind === 'company' && field(t.who, input('job', { required: true })),
        kind === 'company' && field(t.headcount, input('headcount', { type: 'number', min: 1, max: 9999, value: 1 })),
        field(t.city, input('city', { maxlength: 120 })),
        field(t.message, h('textarea', { name: 'message', rows: 3, maxlength: 1500 }), true),
        h('input', { name: 'website', class: 'trap', tabindex: -1, autocomplete: 'off', 'aria-hidden': 'true' }),
        h(
          'label',
          { class: 'ok wide' },
          h('input', { type: 'checkbox', name: 'consent', required: true }),
          h('span', {}, t.consent),
        ),
        h('div', { class: 'wide' }, send),
        msg,
      )
      box.append(
        f,
        h(
          'details',
          { class: 'small' },
          h('summary', {}, t.privacy),
          h('p', {}, t.controller + ' ' + d.widget.controller + '. ' + t.privacyText),
        ),
      )
    }
    draw()
    if (kinds.indexOf('candidate') >= 0)
      box.choose = function (id) {
        kind = 'candidate'
        pick = id
        draw()
        box.scrollIntoView({ behavior: 'smooth', block: 'start' })
        box.querySelector('input[name=name]').focus({ preventScroll: true })
      }
    return box
  }

  var chooser = {}
  function render(el, slug, lang, d) {
    var t = d.widget.texts
    var c = d.widget.config
    var only = (el.getAttribute('data-pokaz') || '')
      .toLowerCase()
      .split(/[\s,]+/)
      .map(function (p) {
        return PARTS[p]
      })
      .filter(Boolean)
    var on = function (p) {
      return only.length ? only.indexOf(p) >= 0 : c.show[p]
    }
    var root = el.shadowRoot || el.attachShadow({ mode: 'open' })
    root.textContent = ''
    try {
      var sheet = new CSSStyleSheet()
      sheet.replaceSync(CSS)
      root.adoptedStyleSheets = [sheet]
    } catch (e) {
      root.append(h('style', {}, CSS))
    }
    var w = h('div', { class: 'w', lang: lang })
    w.style.setProperty('--c', d.widget.color)
    if (on('langs')) {
      var bar = h('div', { class: 'row lang' })
      Object.keys(LANGS).forEach(function (k) {
        bar.append(
          h(
            'button',
            {
              type: 'button',
              lang: k,
              'aria-pressed': String(k === lang),
              click: function () {
                draw(el, k)
              },
            },
            LANGS[k],
          ),
        )
      })
      w.append(bar)
    }
    if (on('about') && (d.headline || d.about))
      w.append(
        h('section', {}, h('h2', {}, d.headline || d.name), d.about && h('p', { class: 'pre' }, d.about)),
      )
    if (on('jobs')) {
      var list = h('ul', { class: c.layout === 'cards' ? 'cards' : '' })
      d.jobs.forEach(function (j) {
        list.append(
          h(
            'li',
            {},
            h('h3', {}, j.title),
            h('p', { class: 'small' }, [j.city, j.pay, j.start, j.temp && t.temp].filter(Boolean).join(' · ')),
            j.description && h('p', { class: 'pre' }, j.description),
            h(
              'button',
              {
                type: 'button',
                click: function () {
                  if (chooser[slug]) chooser[slug](j.id)
                  else if (d.phone) location.href = tel(d.phone)
                },
              },
              t.apply,
            ),
          ),
        )
      })
      w.append(
        h(
          'section',
          {},
          h('h2', {}, t.jobs),
          d.jobs.length ? list : h('p', {}, t.noJobs),
          d.jobs.length && d.kraz_number && h('p', { class: 'small' }, t.register + ': ' + d.kraz_number),
        ),
      )
    }
    var kinds = ['candidate', 'company'].filter(on)
    if (kinds.length) {
      var box = forms(slug, d, kinds)
      if (box.choose) chooser[slug] = box.choose
      w.append(box)
    }
    if (on('contact')) {
      var s = h('section', {}, h('h2', {}, t.contact))
      if (d.phone) s.append(h('p', {}, h('a', { href: tel(d.phone) }, d.phone)))
      if (d.whatsapp) s.append(h('p', {}, h('a', { href: wa(d.whatsapp) }, 'WhatsApp: ' + d.whatsapp)))
      if (d.email) s.append(h('p', {}, h('a', { href: 'mailto:' + d.email }, d.email)))
      if (d.address) s.append(h('p', {}, d.address))
      if (d.hours) s.append(h('p', {}, d.hours))
      w.append(s)
    }
    root.append(w)
  }
  function fail(e) {
    console.warn('[MiSK] Nie udało się wczytać danych agencji:', e.message)
  }
  function draw(el, lang) {
    var slug = el.getAttribute('data-misk-agencja') || DEFAULT
    if (!slug) return
    load(slug, lang)
      .then(function (d) {
        render(el, slug, lang, d)
      })
      .catch(fail)
  }
  function fill(el, slug) {
    load(slug, langOf(el))
      .then(function (d) {
        var k = (el.getAttribute('data-misk-pole') || '').trim()
        var all = {
          nazwa: d.name,
          haslo: d.headline,
          opis: d.about,
          telefon: d.phone,
          whatsapp: d.whatsapp,
          email: d.email,
          adres: d.address,
          godziny: d.hours,
          kraz: d.kraz_number,
        }
        d.widget.config.fields.forEach(function (f) {
          all[f.key] = f.value
        })
        // Nieznana nazwa: zostaje tekst, który był na stronie
        if (!Object.prototype.hasOwnProperty.call(all, k)) return
        var v = all[k] || ''
        el.textContent = v
        if (v.indexOf('\n') >= 0) el.style.whiteSpace = 'pre-line'
        if (el.tagName === 'A' && v) {
          if (k === 'telefon') el.href = tel(v)
          if (k === 'whatsapp') el.href = wa(v)
          if (k === 'email') el.href = 'mailto:' + v
        }
      })
      .catch(fail)
  }
  /** Teksty zmienione w MiSK: tylko na potwierdzonej stronie agencji, cały tekst elementu, zawsze jako tekst */
  var changed = new WeakMap()
  function edit(slug) {
    load(slug, langOf(document.documentElement))
      .then(function (d) {
        var list = d.widget.edits || []
        if (!list.length || location.hostname.toLowerCase().replace(/^www\./, '') !== d.widget.host) return
        var path = location.pathname.replace(/\/+$/, '') || '/'
        var to = new Map()
        list.forEach(function (e) {
          if (e.path === path) to.set(e.from, e.to)
        })
        if (!to.size) return
        var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walk.nextNode()) {
          var n = walk.currentNode
          if (changed.get(n) === n.data) continue
          var v = to.get(n.data.replace(/\s+/g, ' ').trim())
          var p = n.parentElement
          if (v === undefined || !p || p.closest('script,style,textarea,noscript,[data-misk-pole]')) continue
          var old = n.data.trim()
          n.data = /^\s*/.exec(n.data)[0] + v + /\s*$/.exec(n.data)[0]
          changed.set(n, n.data)
          var a = p.closest('a[href]')
          var href = a ? a.getAttribute('href') : ''
          if (/^tel:/i.test(href) && /\d{3}/.test(v)) a.setAttribute('href', tel(v))
          if (/^mailto:/i.test(href) && old.indexOf('@') > 0 && v.indexOf('@') > 0) a.setAttribute('href', 'mailto:' + v)
        }
      })
      .catch(fail)
  }
  var done = new WeakSet()
  function scan() {
    var blocks = document.querySelectorAll('[data-misk-agencja]')
    blocks.forEach(function (el) {
      if (done.has(el)) return
      done.add(el)
      draw(el, langOf(el))
    })
    var slug = DEFAULT || (blocks[0] && blocks[0].getAttribute('data-misk-agencja'))
    if (!slug) return
    document.querySelectorAll('[data-misk-pole]').forEach(function (el) {
      if (done.has(el)) return
      done.add(el)
      fill(el, slug)
    })
    if (document.body) edit(slug)
  }
  window.__miskAgencja = {
    scan: scan,
    /** Podgląd w MiSK po zapisaniu zmian */
    reload: function () {
      cache = {}
      done = new WeakSet()
      scan()
    },
  }
  scan()
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan)
  // Strony, które dorysowują treść później (kreatory, React)
  var wait
  new MutationObserver(function () {
    clearTimeout(wait)
    wait = setTimeout(scan, 100)
  }).observe(document.documentElement, { childList: true, subtree: true })
})()

// The address bar's QR popup interpolated the page URL into innerHTML and
// left <qr-code> clickable, so quotes or markup broke/injected into the shell
// and clicking the QR code navigated the entire browser window away from its UI.

import { expect } from 'chai'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = (await readFile(new URL('../../src/pages/static/js/qr-popup.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const qrCss = (await readFile(new URL('../../src/pages/theme/qr.css', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')

function makeElement (tagName) {
  const attrs = new Map()
  const listeners = new Map()
  const el = {
    tagName: tagName.toUpperCase(),
    children: [],
    dataset: {},
    className: '',
    textContent: '',
    onclick: null,
    setAttribute (name, value) { attrs.set(name, String(value)) },
    getAttribute (name) { return attrs.has(name) ? attrs.get(name) : null },
    hasAttribute (name) { return attrs.has(name) },
    append (...nodes) { this.children.push(...nodes) },
    replaceChildren (...nodes) { this.children = [...nodes] },
    addEventListener (type, fn, capture = false) {
      const list = listeners.get(type) || []
      list.push({ fn, capture: Boolean(capture) })
      listeners.set(type, list)
    },
    dispatchEvent (event) {
      for (const { fn } of listeners.get(event.type) || []) {
        fn(event)
        if (event.immediateStopped) break
      }
      return !event.defaultPrevented
    },
    querySelector (selector) {
      for (const child of this.children) {
        if (selector.startsWith('.') && child.className.split(/\s+/).includes(selector.slice(1))) return child
        if (!selector.startsWith('.') && child.tagName === selector.toUpperCase()) return child
        const nested = child.querySelector(selector)
        if (nested) return nested
      }
      return null
    }
  }
  return el
}

function loadQRPopupClass () {
  let defined = null
  const context = {
    document: { createElement: (tag) => makeElement(tag) },
    HTMLElement: class {
      constructor () {
        Object.assign(this, makeElement('qr-popup'))
      }
    },
    Event: class {
      constructor (type) { this.type = type }
    },
    customElements: {
      define (name, ctor) { if (name === 'qr-popup') defined = ctor }
    }
  }
  const body = source.replace(/^import\s+['"][^'"]+['"]\s*\n+/, '')
  vm.runInNewContext(body, context)
  return defined
}

describe('QR popup security and navigation guard', function () {
  const QRPopup = loadQRPopupClass()

  it('never writes the page URL through innerHTML', function () {
    expect(source).to.not.contain('innerHTML')
  })

  it('preserves quotes, ampersands, and angle brackets as literal text and src attribute', function () {
    const evilUrl = 'https://example.com/?a=1&b="hello"<img src=x onerror=alert(1)>'
    const popup = new QRPopup()
    popup.setAttribute('url', evilUrl)
    popup.setAttribute('visible', '')
    popup.connectedCallback()

    const qrCode = popup.querySelector('qr-code')
    const qrUrl = popup.querySelector('.qr-url')
    expect(qrCode.getAttribute('src')).to.equal(evilUrl)
    expect(qrUrl.textContent).to.equal(evilUrl)
    expect(qrUrl.children).to.have.length(0)
  })

  it('stops clicks on the qr-code elf from navigating the shell window', function () {
    const popup = new QRPopup()
    popup.setAttribute('url', 'https://example.com/')
    popup.connectedCallback()

    const qrCode = popup.querySelector('qr-code')
    let elfHandlerCalled = false
    qrCode.addEventListener('click', () => { elfHandlerCalled = true }, true)

    const clickEvent = {
      type: 'click',
      defaultPrevented: false,
      immediateStopped: false,
      preventDefault () { this.defaultPrevented = true },
      stopImmediatePropagation () { this.immediateStopped = true }
    }
    qrCode.dispatchEvent(clickEvent)

    expect(clickEvent.defaultPrevented).to.equal(true)
    expect(clickEvent.immediateStopped).to.equal(true)
    expect(elfHandlerCalled).to.equal(false)
  })

  it('disables pointer events on .qr-popup qr-code in CSS, as in Link Device and AI mesh', function () {
    expect(qrCss).to.match(/\.qr-popup qr-code \{[^}]*pointer-events: none;/)
  })
})

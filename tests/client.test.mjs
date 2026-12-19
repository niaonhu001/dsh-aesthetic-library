import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  let captured = null
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { captured = def } } },
    console,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(captured, 'client module must register through __ModuleLoader__.load')
  assert.equal(captured.id, 'dsh-aesthetic-library')
  const React = {
    createElement: (...args) => ({ type: args[0], props: args[1], children: args.slice(2) }),
    useEffect() {},
    useRef(value) { return { current: value } },
    useState(value) { return [value, () => {}] },
  }
  const mod = captured.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require: ${name}`)
  })
  return mod
}

test('client registers both management slots and bilingual dictionaries', async () => {
  const mod = loadClient()
  assert.deepEqual(Array.from(mod.inject), ['slots', 'locale', 'sidebarRightTabs', 'inputTriggers', 'sessions'])

  const dicts = new Map()
  const registrations = []
  const tabDefinitions = []
  const referenceSources = []
  const ctx = {
    effect(run) { return run() },
    get() { return undefined },
    sessions: { scope() { return undefined } },
    inputTriggers: {
      registerSource(source) {
        referenceSources.push(source)
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(definition) {
        tabDefinitions.push(definition)
        return () => {}
      },
    },
    locale: {
      register(ns, locale, dict) {
        assert.equal(ns, 'dsh-aesthetic-library')
        dicts.set(locale, dict)
        return () => {}
      },
      bind() { return key => dicts.get('zh')?.[key] ?? key },
      subscribe() { return () => {} },
    },
    slots: {
      inject(name, run) {
        const known = ['sidebar.panellist', 'main', 'sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']
        assert.ok(known.includes(name), `unexpected slot ${name}`)
        return run()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  mod.apply(ctx)

  const zh = dicts.get('zh')
  const en = dicts.get('en')
  assert.ok(zh && en)
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())

  const sidebar = registrations.find(entry => entry.options.name === 'sidebar.panellist')
  const main = registrations.find(entry => entry.options.name === 'main')
  assert.ok(sidebar && main)
  assert.equal(sidebar.options.id, 'aesthetic-library')
  assert.equal(main.options.key, sidebar.options.id)
  assert.equal(sidebar.options.label(), zh.title)
  assert.equal(typeof sidebar.component, 'function')
  assert.equal(typeof main.component, 'function')

  // 挂载主面板的包裹组件，再以初始状态渲染一次 Panel 本体，确保能看到 ctx 且首屏不抛错。
  const wrapper = main.component()
  const tree = wrapper.type(wrapper.props)
  assert.equal(tree.type, 'div')
  assert.match(tree.props.className, /\bal-root\b/)
  const types = []
  const walk = (node) => {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (node.type) types.push(typeof node.type === 'function' ? 'fn' : node.type)
    if (node.children) walk(node.children)
  }
  walk(tree)
  assert.ok(types.includes('header'))
  assert.ok(types.includes('nav'))

  // 右侧栏快速插入：注册 tab 类型、body 与 title 使用同一个 id，首屏可渲染。
  assert.equal(tabDefinitions.length, 1)
  const rightTab = tabDefinitions[0]
  assert.ok(typeof rightTab.kind === 'string' && rightTab.kind.length > 0)
  assert.equal(typeof rightTab.title, 'function')
  assert.ok(Array.isArray(rightTab.guide) && rightTab.guide.length === 1)
  const rightBody = registrations.find(entry => entry.options.name === 'sidebar.right.pane.tab')
  const rightTitle = registrations.find(entry => entry.options.name === 'sidebar.right.pane.tab.title')
  assert.ok(rightBody && rightTitle)
  assert.equal(rightBody.options.key, rightTab.id)
  assert.equal(rightTitle.options.key, rightTab.id)
  const rightWrapper = rightBody.component()
  const rightTree = rightWrapper.type(rightWrapper.props)
  assert.equal(rightTree.type, 'div')
  assert.match(rightTree.props.className, /\balr-root\b/)

  // 引用 chip 的 codec：提交时把 ref 展开成让模型去取完整资产的指令。
  assert.equal(referenceSources.length, 1)
  const source = referenceSources[0]
  assert.ok(source.codec && typeof source.codec.serialize === 'function')
  const ref = JSON.stringify({ id: 'asset-1', name: '测试资产', kind: 'style', label: '美学风格 · 测试资产' })
  assert.equal(source.codec.clipboardText(ref), '美学风格 · 测试资产')
  const instruction = await source.codec.serialize(ref)
  assert.match(instruction, /asset-1/)
  assert.match(instruction, /aesthetic_library/)
})

test('client locale dictionaries cover the three asset kinds', () => {
  const mod = loadClient()
  const dicts = new Map()
  mod.apply({
    effect(run) { return run() },
    get() { return undefined },
    sessions: { scope() { return undefined } },
    inputTriggers: { registerSource() { return () => {} } },
    sidebarRightTabs: {
      register() { return () => {} },
    },
    locale: {
      register(ns, locale, dict) { dicts.set(locale, dict); return () => {} },
      bind() { return key => key },
      subscribe() { return () => {} },
    },
    slots: {
      inject(name, run) { return run() },
      register() { return () => {} },
    },
  })
  for (const locale of ['zh', 'en']) {
    for (const kind of ['character', 'style', 'theme', 'animation']) {
      assert.equal(typeof dicts.get(locale)[`kind_${kind}`], 'string')
      assert.equal(typeof dicts.get(locale)[`emptyKind_${kind}`], 'string')
    }
  }
})

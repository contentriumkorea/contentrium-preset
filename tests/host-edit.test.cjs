'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const panel = require('../panel.js');

// Run the actual host modules with a read-only simulated installation and no real user data.
function loadHost(options = {}) {
  const root = path.resolve(__dirname, '..');
  const data = new Map(), scripts = [];
  for (const dir of ['jsx', 'library', 'library/fonts']) {
    for (const file of fs.readdirSync(path.join(root, dir))) {
      if (!/\.(jsx|json|webm)$/.test(file)) continue;
      data.set('/app/' + dir + '/' + file, fs.readFileSync(path.join(root, dir, file)));
    }
  }
  function Folder(p) {
    if (!(this instanceof Folder)) return new Folder(p);
    this.fsName = p;
    this.exists = false;
    Object.defineProperty(this, 'parent', {get: () => Folder(path.posix.dirname(p))});
  }
  Folder.userData = Folder('/user');
  function File(p) {
    if (!(this instanceof File)) return new File(p);
    this.fsName = p;
    this.parent = Folder(path.posix.dirname(p));
    this.exists = data.has(p);
    this.length = data.get(p)?.length || 0;
    this.modified = new Date(0);
    this.open = mode => mode === 'r' && this.exists;
    this.close = () => true;
    this.read = () => data.get(p).toString(this.encoding === 'BINARY' ? 'latin1' : 'utf8');
  }
  function CompItem() {}
  function TextLayer() {}
  const layer = Object.assign(new TextLayer(), {id: 5, name: 'Sample', comment: '', property: () => null});
  const comp = Object.assign(new CompItem(), {id: 1, time: 0, frameDuration: 1 / 30, selectedLayers: [layer], selectedProperties: []});
  const app = {project: {revision: 1, activeItem: comp, toolType: 8, file: null}, activeViewer: {type: 1, active: true}, version: '27.0'};
  const $ = {fileName: '/app/jsx/engine.jsx'};
  const context = vm.createContext({$, app, File, Folder, CompItem, TextLayer, isValid: Boolean,
    ToolType: {Tool_TextH: 8, Tool_TextV: 9}, ViewerType: {VIEWER_COMPOSITION: 1}});
  if (options.es3) vm.runInContext('Array.isArray = undefined', context);
  $.evalFile = file => {
    const prev = $.fileName;
    scripts.push(file.fsName);
    $.fileName = file.fsName;
    try {
      const result = vm.runInContext(file.read(), context, {filename: path.posix.basename(file.fsName)});
      if (file.fsName === '/app/jsx/operation-library.jsx' && options.configure)
        $.cpOperationLibrary.configure = options.configure;
      return result;
    } finally { $.fileName = prev; }
  };
  $.evalFile(File($.fileName));
  function call(method, args = {}) {
    const response = JSON.parse($.contentriumPreset.call(method, JSON.stringify(args)));
    assert.ok(response.ok, JSON.stringify(response.error));
    return response.result;
  }
  return {app, $, comp, layer, call, scripts, context};
}

test('a clean CEP host starts without Array.isArray and uses only the bundled Grid reference', () => {
  const h = loadHost({es3: true});
  const status = h.call('hostStatus', {compactOptions: true});
  assert.equal(status.animatedFonts.available.length, 1);
  assert.deepEqual(status.animatedFonts.issues, []);
  assert.ok(h.scripts.includes('/app/jsx/grid-reference.jsx'));
  assert.deepEqual(Array.from(h.$.cpPresetBuilder.build({generator: {effectStack: ['test']}}, {}).effectStack), ['test']);
  assert.equal(vm.runInContext('typeof Array.isArray', h.context), 'undefined');
});

test('passive text polling leaves live text alone and returns to Edit without redundant reads', () => {
  const {app, $, call, layer, comp} = loadHost();
  const colorReads = [];
  $.cpColors.enumerate = layers => {
    colorReads.push(Array.from(layers, l => l.id));
    return {warnings: [], controls: []};
  };
  let reads = 0;
  $.cpOperationModel.state = () => {
    reads++;
    return {applied: [{id: 'one', variantId: 'fixture'}], controls: [], errors: []};
  };
  const first = call('getState', {passive: true});
  assert.deepEqual(first.errors, []);
  assert.deepEqual(colorReads, []);
  assert.equal(first.wantsRevealEditTab, true);
  assert.ok(first.pollKey);
  const request = {passive: true, since: first.pollKey, watchSelection: first.selectionSignature};
  app.project.revision++;
  for (const tool of [8, 9]) {
    app.project.toolType = tool;
    assert.deepEqual(call('getState', request), {deferred: true});
  }
  assert.equal(reads, 1);
  app.activeViewer.active = false;
  const settled = call('getState', request);
  assert.equal(settled.projectRevision, 2);
  assert.deepEqual(call('getState', {passive: true, since: settled.pollKey}), {unchanged: true});
  assert.equal(reads, 2);
  call('getState');
  assert.deepEqual(colorReads, [[5]]);
  comp.selectedLayers = [layer, {id: 7, comment: '', name: 'Other', property: () => null}];
  assert.deepEqual(call('getState', request).context.layerIds, [5, 7]);
  assert.deepEqual(colorReads, [[5], [7]]);
});

test('compact options preserve verified pack capabilities and leave unsupported entries unavailable', () => {
  const id = 'cpr_0123456789abcdef01234567';
  const h = loadHost({configure({catalog}) {
    catalog.entries.push({variants: [
      {id, type: 1, applyRuntime: 'operations-v1', available: true, applyDirections: ['both'], applyTarget: 'text'},
      {id: 'clip', type: 10, sourceTraits: {containsAudio: true, hasInOutAnims: true, canBeUsedAsTexture: false}},
      {id: 'blocked', type: 10, recipe: 'recipes/blocked.cpr.json', available: false}
    ]});
  }});
  let modelReads = 0;
  h.$.cpPrecomp.nativeModel = () => { modelReads++; };
  const options = h.call('hostStatus', {compactOptions: true}).applyOptions;
  assert.equal(modelReads, 0);
  assert.equal(options.groups.length, 8);
  const expanded = panel.expandApplyOptions(options);
  assert.deepEqual({...expanded.byVariant}, h.call('hostStatus').applyOptions.byVariant);
  assert.equal(expanded.byVariant.clip.containsAudio, true);
  assert.equal(expanded.byVariant.blocked, undefined);
  const entries = [{variants: [{id, type: 1, recipe: 'recipes/' + id + '.cpr.json'}, {id: 'unknown', type: 1, recipe: 'other'}]}];
  panel.attachOperationCapabilities(entries, {applyOptions: expanded});
  assert.equal(entries[0].variants[0].applyTarget, 'text');
  assert.equal(entries[0].variants[1].available, false);
});

test('reopening a panel on the same host reuses the engine and the active library', () => {
  const h = loadHost();
  const first = h.$.contentriumPreset, before = h.scripts.length;
  h.$.evalFile(h.context.File(h.$.fileName));
  assert.equal(h.$.contentriumPreset, first);
  assert.equal(h.scripts.length, before + 1);
  assert.equal(panel.statePollDelay(0), 750);
  assert.equal(panel.statePollDelay(5), 1500);
});

test('generated fade can be combined and fades out at the last frame', () => {
  const { $ } = loadHost();
  const end = 9 - 1 / 30;
  const recipe = {features: {}, curve: 'ease'};
  const code = $.cpOverlay.expression(recipe, 'opacity', 'sample', {timelineVersion: true, direction: 'out'});
  assert.ok(code.includes('/*CP_VALUE*/'));
  const marker = {time: end - 1, parameters: {cpTimeline:'1', cpInstanceId:'sample', cpRole:'out', cpEnabled:'1'}};
  const at = time => vm.runInNewContext(code, {time, value: 100, thisComp: {frameDuration: 1 / 30},
    thisLayer: {inPoint: 0, outPoint: 9, marker: {numKeys: 1, key: () => marker}}});
  assert.equal(at(end - 1), 100);
  assert.equal(at(end - .5), 50);
  assert.equal(at(end), 0);
});

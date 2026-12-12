import {describe, expect, it} from 'vitest';
import {fixJSON, fixZip, platforms, type Options, type Platform} from '../src/index.ts';

type Json = Record<string, unknown>;

const ASSET_ID = 'cd21514d0531fdffb22204e0ec5ed84a';

const costume = (name = 'costume1'): Json => ({
  name,
  bitmapResolution: 1,
  dataFormat: 'svg',
  assetId: ASSET_ID,
  md5ext: `${ASSET_ID}.svg`,
  rotationCenterX: 0,
  rotationCenterY: 0
});

const makeSprite = (overrides: Json = {}): Json => ({
  isStage: false,
  name: 'Sprite1',
  variables: {},
  lists: {},
  broadcasts: {},
  blocks: {},
  comments: {},
  currentCostume: 0,
  costumes: [costume()],
  sounds: [],
  volume: 100,
  layerOrder: 1,
  visible: true,
  x: 0,
  y: 0,
  size: 100,
  direction: 90,
  draggable: false,
  rotationStyle: 'all around',
  ...overrides
});

const makeStage = (overrides: Json = {}): Json => ({
  isStage: true,
  name: 'Stage',
  variables: {},
  lists: {},
  broadcasts: {},
  blocks: {},
  comments: {},
  currentCostume: 0,
  costumes: [costume('backdrop1')],
  sounds: [],
  volume: 100,
  layerOrder: 0,
  tempo: 60,
  videoTransparency: 50,
  videoState: 'on',
  textToSpeechLanguage: null,
  ...overrides
});

const makeProject = (overrides: Json = {}): Json => ({
  targets: [makeStage(), makeSprite()],
  extensions: [],
  monitors: [],
  meta: {semver: '3.0.0', vm: '0.2.0', agent: ''},
  ...overrides
});

/** Run fixJSON on an already parsed object and return it for inspection. */
const fix = (project: Json, options?: Options): Json => fixJSON(project, options) as Json;

const targetsOf = (project: Json): Json[] => project.targets as Json[];
const targetOf = (project: Json, index: number): Json => targetsOf(project)[index] as Json;

const spriteVariable = (value: unknown): Json =>
  makeSprite({variables: {variableId: ['score', value]}});

describe('fixJSON', () => {
  it('modifies parsed input in place and returns the same object', () => {
    const project = makeProject();
    expect(fix(project)).toBe(project);
  });

  it('accepts project.json as a JSON string', () => {
    const project = makeProject({
      targets: [makeStage(), spriteVariable({value: 1})]
    });
    const fixed = fixJSON(JSON.stringify(project)) as Json;
    expect((targetOf(fixed, 1).variables as Json).variableId).toEqual(['score', '[object Object]']);
  });

  it('fixes variables whose type is not Scratch compatible', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({
          variables: {
            objectVariable: ['score', {value: 1}],
            namedVariable: [42, 'number'],
            cloudVariable: ['highscore', 0, 'not a boolean']
          }
        })
      ]
    });

    const target = targetOf(fix(project), 1);
    expect(target.variables).toEqual({
      objectVariable: ['score', '[object Object]'],
      namedVariable: ['42', 'number'],
      cloudVariable: ['highscore', 0]
    });
  });

  it('keeps non-scalar variables on the turbowarp platform', () => {
    const project = makeProject({
      targets: [makeStage(), spriteVariable({value: 1})]
    });

    const target = targetOf(fix(project, {platform: 'turbowarp'}), 1);
    expect((target.variables as Json).variableId).toEqual(['score', {value: 1}]);
  });

  it('fixes lists', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({lists: {listId: [99, 'not an array']}})
      ]
    });

    // A non-array list value becomes an empty list, but keep one element to test coercion.
    const listTarget = targetOf(fix(project), 1);
    expect((listTarget.lists as Json).listId).toEqual(['99', []]);

    const elements = makeProject({
      targets: [makeStage(), makeSprite({lists: {listId: ['items', [1, 'two', null, true]]}})]
    });
    expect((targetOf(fix(elements), 1).lists as Json).listId).toEqual([
      'items',
      [1, 'two', 'null', true]
    ]);
  });

  it('throws for an unknown platform', () => {
    const project = makeProject();
    expect(() => fix(project, {platform: 'unknown' as Platform})).toThrow(
      'Unknown platform: unknown'
    );
  });

  it('throws for input that is not JSON or an object', () => {
    expect(() => fixJSON(42 as unknown as object)).toThrow(
      'Unable to tell how to interpret input as JSON'
    );
  });

  it('throws for input that is not parseable JSON', () => {
    expect(() => fixJSON('{not json')).toThrow(SyntaxError);
  });

  it('throws for Scratch 2 projects', () => {
    expect(() => fix({objName: 'Stage'})).toThrow('Scratch 2 (sb2) projects not supported');
  });

  it('repairs a sprite.json (not a whole project)', () => {
    const sprite = makeSprite({name: 'Sprite2', rotationStyle: 'bogus', x: '12'});
    const fixed = fix(sprite);
    expect(fixed.name).toBe('Sprite2');
    expect(fixed.rotationStyle).toBe('all around');
    expect(fixed.x).toBe(12);
    // No project-level fields were invented.
    expect(fixed.targets).toBeUndefined();
  });

  it('coerces invalid sprite fields', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({rotationStyle: 'sideways', x: '10', y: 'not a number', layerOrder: 0})
      ]
    });

    const sprite = targetOf(fix(project), 1);
    expect(sprite.rotationStyle).toBe('all around');
    expect(sprite.x).toBe(10);
    expect(sprite.y).toBe(0);
    expect(sprite.layerOrder).toBe(1);
  });

  it('fixes invalid costumes and sounds', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({
          costumes: [
            {name: 'vector', dataFormat: 'invalid', assetId: ASSET_ID, md5ext: `${ASSET_ID}.svg`},
            {name: 'bitmap', dataFormat: 'invalid', assetId: ASSET_ID},
            {name: 'gone', dataFormat: 'png'}
          ],
          sounds: [{name: 'beep', dataFormat: 'flac', assetId: ASSET_ID}]
        })
      ]
    });

    const sprite = targetOf(fix(project), 1);
    const costumes = sprite.costumes as Json[];
    expect(costumes).toHaveLength(2);
    expect(costumes[0]?.dataFormat).toBe('svg');
    expect(costumes[1]?.dataFormat).toBe('png');
    expect(sprite.sounds).toEqual([{name: 'beep', dataFormat: 'mp3', assetId: ASSET_ID}]);

    const empty = makeProject({
      targets: [makeStage(), makeSprite({costumes: [], sounds: []})]
    });
    const fixedCostumes = targetOf(fix(empty), 1).costumes as Json[];
    expect(fixedCostumes).toHaveLength(1);
    expect(fixedCostumes[0]?.name).toBe('costume1');
  });

  it('fixes the stage and puts it first', () => {
    const project = makeProject({
      targets: [
        makeSprite(),
        makeStage({name: 'not stage', videoState: 'bogus', layerOrder: 3}),
        makeStage()
      ]
    });

    const fixed = fix(project);
    const targets = targetsOf(fixed);
    expect(targets).toHaveLength(2);
    const stage = targetOf(fixed, 0);
    expect(stage.isStage).toBe(true);
    expect(stage.name).toBe('Stage');
    expect(stage.videoState).toBe('off');
    expect(stage.layerOrder).toBe(0);
  });

  it('adds an empty stage when the project has none', () => {
    const project = makeProject({targets: [makeSprite()]});
    const fixed = fix(project);
    const targets = targetsOf(fixed);
    expect(targets).toHaveLength(2);
    expect(targetOf(fixed, 0).isStage).toBe(true);
    expect(targetOf(fixed, 0).name).toBe('Stage');
  });

  it('removes monitors from unknown extensions', () => {
    const project = makeProject({
      monitors: [
        {opcode: 'motion_xposition'},
        {opcode: 'pen_clear'},
        {opcode: 'tw_getTime'},
        {opcode: 'unknownExtension_opcode'}
      ]
    });

    const fixed = fix(project);
    expect(fixed.monitors).toEqual([{opcode: 'motion_xposition'}, {opcode: 'pen_clear'}]);
  });

  it('throws when a monitor opcode is not a string', () => {
    const project = makeProject({monitors: [{opcode: 42}]});
    expect(() => fix(project)).toThrow('monitor 0 opcode is not a string');
  });

  it('applies the spork backwards-compatibility fixes', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({
          blocks: {
            prototype: {
              opcode: 'procedures_prototype',
              inputs: {},
              fields: {},
              shadow: false
            },
            argument: {
              opcode: 'argument_reporter_boolean',
              inputs: {},
              fields: {},
              parent: 'prototype',
              shadow: false
            },
            stop: {
              opcode: 'control_stop',
              inputs: {},
              fields: {STOP_OPTION: ['other scripts in sprite', null]}
            }
          }
        })
      ]
    });

    const blocks = targetOf(fix(project), 1).blocks as Json;
    expect((blocks.prototype as Json).shadow).toBe(true);
    expect((blocks.argument as Json).shadow).toBe(true);
    expect((blocks.stop as Json).mutation).toEqual({
      tagName: 'mutation',
      hasnext: 'true',
      children: []
    });
  });

  it('repairs block inputs and deletes broken compressed references', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({
          blocks: {
            valid: {
              opcode: 'looks_say',
              inputs: {MESSAGE: [1, [10, true]]},
              fields: {}
            },
            broken: {
              opcode: 'looks_say',
              inputs: {MESSAGE: [1, [11, 'message', 42]]},
              fields: {}
            },
            substack: {
              opcode: 'control_if',
              inputs: {SUBSTACK: [2, [12, 'variable', 'variableId']]},
              fields: {}
            },
            reference: [12, 'variable', 42]
          },
          variables: {variableId: ['variable', 0]}
        })
      ]
    });

    const blocks = targetOf(fix(project), 1).blocks as Json;
    const valid = blocks.valid as Json;
    // A boolean is not a valid number native value, so it is stringified.
    expect((valid.inputs as Json).MESSAGE).toEqual([1, [10, 'true']]);
    // A broken compressed native is replaced with null instead of throwing.
    expect(((blocks.broken as Json).inputs as Json).MESSAGE).toEqual([1, null]);
    const substack = (blocks.substack as Json).inputs as Json;
    expect(substack.SUBSTACK).toEqual([2, null]);
    // A compressed variable reference with a non-string ID is deleted entirely.
    expect(blocks.reference).toBeUndefined();
  });

  it('throws for an unknown compressed native type', () => {
    const project = makeProject({
      targets: [
        makeStage(),
        makeSprite({
          blocks: {
            bad: {opcode: 'looks_say', inputs: {MESSAGE: [1, [99, 'x']]}, fields: {}}
          }
        })
      ]
    });

    expect(() => fix(project)).toThrow('Unknown native type: 99');
  });

  it('reports what it changed through logCallback', () => {
    const messages: string[] = [];
    const project = makeProject({targets: [makeStage(), makeSprite({x: '10', layerOrder: 0})]});

    fix(project, {logCallback: (message) => messages.push(message)});

    expect(messages.length).toBeGreaterThan(0);
    expect(messages).toContain('sprite had invalid layerOrder');
    expect(messages).toContain('checking target 1');
  });

  it('exposes the platform profiles', () => {
    expect(platforms.scratch.allowsNonScalarVariables).toBe(false);
    expect(platforms.turbowarp.allowsNonScalarVariables).toBe(true);
  });
});

describe('fixZip', () => {
  it('repairs project.json inside a zip and is deterministic', async () => {
    const {default: JSZip} = await import('@sailfish/jszip');

    const broken = makeProject({
      targets: [makeStage({name: 'stage'}), spriteVariable({value: 1})]
    });

    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(broken));
    zip.file(`${ASSET_ID}.svg`, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const brokenZip = await zip.generateAsync({type: 'uint8array'});

    const fixed = await fixZip(brokenZip);
    expect(fixed).toBeInstanceOf(Uint8Array);

    const reloaded = await JSZip.loadAsync(fixed);
    const projectFile = reloaded.file('project.json');
    expect(projectFile).not.toBeNull();
    const fixedJSON = JSON.parse(await (projectFile as NonNullable<typeof projectFile>).async('text')) as Json;

    const targets = targetsOf(fixedJSON);
    expect((targets[0] as Json).name).toBe('Stage');
    expect(((targets[1] as Json).variables as Json).variableId).toEqual([
      'score',
      '[object Object]'
    ]);

    // The same input must always produce the same output.
    const second = await fixZip(brokenZip);
    expect(second).toEqual(fixed);
  });

  it('throws when the zip has no project.json or sprite.json', async () => {
    const {default: JSZip} = await import('@sailfish/jszip');
    const zip = new JSZip();
    zip.file('README.txt', 'hello');
    const brokenZip = await zip.generateAsync({type: 'uint8array'});

    await expect(fixZip(brokenZip)).rejects.toThrow(
      'Could not find project.json or sprite.json.'
    );
  });
});

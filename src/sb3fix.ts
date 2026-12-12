/*!
sb3fix - https://github.com/Sailfish-Studio/sailfish-sb3fix

Copyright (C) 2023-2025 Thomas Weber

This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.
*/

/**
 * Repair corrupted Scratch 3 projects.
 *
 * @module @sailfish/sb3fix
 */

import type JSZipType from '@sailfish/jszip';

/** Platform compatibility profiles understood by {@link fixJSON}. */
export type Platform = 'scratch' | 'turbowarp';

/** Runtime behaviour flags for a platform profile. */
export interface PlatformInfo {
  /** If true, variables don't need to be a single string/number/boolean. */
  allowsNonScalarVariables?: boolean;
  /** If true, the platform's editor natively understands spork-isms in project.json. */
  nativelyUnderstandsSpork?: boolean;
}

/** Options accepted by {@link fixJSON} and {@link fixZip}. */
export interface Options {
  /** Defaults to 'scratch'. */
  platform?: Platform;
  logCallback?: (message: string) => void;
}

/** Parsed JSON object with unknown shape, narrowed as sb3fix walks through it. */
type JsonObject = Record<string, unknown>;

const isObject = (obj: unknown): obj is JsonObject => !!obj && typeof obj === 'object';

const isArray = (value: unknown): value is unknown[] => Array.isArray(value);

/**
 * `Object.hasOwn()` but it works in more browsers.
 * @returns true if `Object.hasOwn(obj, property)`.
 */
const hasOwn = (obj: object, property: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, property);

/** Runtime behaviour of each supported platform. */
export const platforms: Record<Platform, PlatformInfo> = {
  scratch: {
    // Although the Scratch website uses spork, the desktop app still doesn't so for now, we'll keep applying the spork fixes there too.
    nativelyUnderstandsSpork: false,
    allowsNonScalarVariables: false
  },
  turbowarp: {
    nativelyUnderstandsSpork: false,
    allowsNonScalarVariables: true
  }
};

const getPlatform = (options: Options): PlatformInfo => {
  if (hasOwn(options, 'platform')) {
    switch (options.platform) {
      case 'scratch':
        return platforms.scratch;
      case 'turbowarp':
        return platforms.turbowarp;
      default:
        throw new Error(`Unknown platform: ${String(options.platform)}`);
    }
  }
  return platforms.scratch;
};

const BUILTIN_EXTENSIONS: string[] = [
  'control',
  'data',
  'event',
  'looks',
  'motion',
  'operators',
  'procedures',
  'argument', // "argument_reporter_boolean" is technically not an extension but we should list here anyways
  'sensing',
  'sound',
  'pen',
  'wedo2',
  'music',
  'microbit',
  'text2speech',
  'translate',
  'videoSensing',
  'ev3',
  'makeymakey',
  'boost',
  'gdxfor'
  // intentionally not listing Sailfish's 'tw' extension here.
];

/**
 * @param project Parsed project.json.
 * @returns Set of valid extensions, including the primitive ones, that the project loads.
 */
const getKnownExtensions = (project: JsonObject): Set<string> => {
  const extensions = project.extensions;
  if (!isArray(extensions)) {
    throw new Error('extensions is not an array');
  }
  const knownExtensions = new Set<string>(BUILTIN_EXTENSIONS);
  for (let i = 0; i < extensions.length; i++) {
    const extension = extensions[i];
    if (typeof extension !== 'string') {
      throw new Error(`extension ${i} is not a string`);
    }
    knownExtensions.add(extension);
  }
  return knownExtensions;
};

/**
 * Fix a project.json or sprite.json. The input object (if any) is modified in place.
 *
 * @param data project.json as a string or as a parsed object already.
 * @param options Optional behaviour controls.
 * @returns Fixed project.json object. If the `data` argument was an object, this will point to the same object.
 */
export const fixJSON = (data: string | object, options: Options = {}): object => {
  const platform = getPlatform(options);

  const log = (message: string): void => {
    options.logCallback?.(message);
  };

  const fixVariableInPlace = (id: string, variable: unknown): void => {
    if (!isArray(variable)) {
      throw new Error(`variable object ${id} is not an array`);
    }

    const name = variable[0];
    if (typeof name !== 'string') {
      log(`variable or list ${id} name was not a string`);
      variable[0] = String(name);
    }

    if (!platform.allowsNonScalarVariables) {
      const value = variable[1];
      if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') {
        log(`variable ${id} value was not a Scratch-compatible value`);
        variable[1] = String(value);
      }
    }

    if (variable.length >= 3) {
      const cloud = variable[2];
      if (cloud !== true) {
        log(`variable ${id} cloud was set but was not true`);
        variable.length = 2;
      }
    }
  };

  const fixListInPlace = (id: string, list: unknown): void => {
    if (!isArray(list)) {
      throw new Error(`list object ${id} is not an array`);
    }

    const name = list[0];
    if (typeof name !== 'string') {
      log(`list ${id} name was not a string`);
      list[0] = String(name);
    }

    let listValue: unknown[] = [];
    const rawListValue = list[1];
    if (isArray(rawListValue)) {
      listValue = rawListValue;
    } else {
      log(`list ${id} value was not an array`);
      list[1] = listValue;
    }

    for (let i = 0; i < listValue.length; i++) {
      const value = listValue[i];
      if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') {
        log(`list ${id} index ${i} was not a Scratch-compatible value`);
        listValue[i] = String(value);
      }
    }
  };

  /**
   * @returns true to keep, false to delete
   */
  const fixCompressedNativeInPlace = (native: unknown[]): boolean => {
    const type = native[0];
    if (typeof type !== 'number') {
      throw new Error('native type is not a number');
    }

    switch (type) {
      // Number primitive: [4, string|number]
      // Positive number primitive: [5, string|number]
      // Whole number primitive: [6, string|number]
      // Integer primitive: [7, string|number]
      // Angle primitive: [8, string|number]
      case 4:
      case 5:
      case 6:
      case 7:
      case 8: {
        if (native.length !== 2) {
          throw new Error(`Number native is of unexpected length: ${native.length}`);
        }
        const value = native[1];
        if (typeof value !== 'string' && typeof value !== 'number') {
          log('number native had invalid value');
          native[1] = String(value);
        }
        return true;
      }

      // Color: [9, hex color]
      case 9: {
        if (native.length !== 2) {
          throw new Error(`Color native is of unexpected length: ${native.length}`);
        }
        const color = native[1];
        if (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color)) {
          log('color native had invalid value');
          native[1] = '#000000';
        }
        return true;
      }

      // Text: [10, string|number]
      case 10: {
        if (native.length !== 2) {
          throw new Error(`Text native is of unexpected length: ${native.length}`);
        }
        const value = native[1];
        if (typeof value !== 'string' && typeof value !== 'number') {
          log('text native had invalid value');
          native[1] = String(value);
        }
        return true;
      }

      // Broadcast: [11, name, id]
      case 11: {
        if (native.length !== 3) {
          throw new Error(`Broadcast native is of unexpected length: ${native.length}`);
        }
        const name = native[1];
        if (typeof name !== 'string') {
          log(`broadcast native name was not a string`);
          native[1] = String(native[1]);
        }
        const id = native[2];
        if (typeof id !== 'string') {
          log(`deleting compressed broadcast reference with non-string ID`);
          return false;
        }
        return true;
      }

      // Variable: [12, variable name, variable id, x?, y?]
      // List: [13, list name, list id, x?, y?]
      // x and y only present if the native is a top-level block
      case 12:
      case 13: {
        if (native.length !== 3 && native.length !== 5) {
          throw new Error(`Variable or list native is of unexpected length: ${native.length}`);
        }
        const name = native[1];
        if (typeof name !== 'string') {
          log(`variable or list native name was not a string`);
          native[1] = String(native[1]);
        }
        const id = native[2];
        if (typeof id !== 'string') {
          log(`deleting compressed variable or list reference with non-string ID`);
          return false;
        }
        return true;
      }

      default:
        throw new Error(`Unknown native type: ${type}`);
    }
  };

  /**
   * @returns true to keep, false to delete
   */
  const fixBlockInPlace = (id: string, block: unknown): boolean => {
    if (isArray(block)) {
      return fixCompressedNativeInPlace(block);
    } else if (isObject(block)) {
      const inputs = block.inputs;
      if (!isObject(inputs)) {
        throw new Error('inputs is not an object');
      }
      for (const [inputName, input] of Object.entries(inputs)) {
        if (!isArray(input)) {
          throw new Error(`block ${id} input ${inputName} is not an array`);
        }
        const isSubstack = inputName.startsWith('SUBSTACK');
        for (let i = 1; i < input.length; i++) {
          const item = input[i];
          if (isArray(item)) {
            if (isSubstack) {
              log(`block ${id} input ${inputName} was not a substack`);
              input[i] = null;
            } else if (!fixCompressedNativeInPlace(item)) {
              // Logging happens in fixCompressedNativeInPlace
              input[i] = null;
            }
          }
        }
      }

      const fields = block.fields;
      if (!isObject(fields)) {
        throw new Error('fields is not an object');
      }
      for (const [fieldName, field] of Object.entries(fields)) {
        if (!isArray(field)) {
          throw new Error(`block ${id} field ${fieldName} is not an array`);
        }
      }

      return true;
    } else {
      throw new Error(`block ${id} is not an object`);
    }
  };

  /**
   * Fix backwards-incompatible changes that Scratch made in the spork migration.
   */
  const fixSporkBackwardsIncompatibilityInPlace = (blocks: JsonObject): void => {
    for (const [blockId, block] of Object.entries(blocks)) {
      if (!isObject(block)) {
        continue;
      }

      const opcode = block.opcode;
      switch (typeof opcode === 'string' ? opcode : undefined) {
        // Custom block definition prototype blocks used to be marked as shadow: true, but spork marks as shadow: false.
        // Our scratch-blocks relies on it being shadow: true to prevent moving, so we'll force it to be that way.
        case 'procedures_prototype':
          if (block.shadow !== true) {
            log(`(spork) forcing shadow on procedures_prototype block ${blockId}`);
            block.shadow = true;
          }
          break;

        // For completeness with the above, set the argument reporter generators to be shadow: true as well.
        case 'argument_reporter_string_number':
        case 'argument_reporter_boolean': {
          const parent =
            typeof block.parent === 'string' ? blocks[block.parent] : undefined;
          if (isObject(parent) && parent.opcode === 'procedures_prototype' && block.shadow !== true) {
            log(`(spork) forcing shadow on ${opcode} block ${blockId}`);
            block.shadow = true;
          }
          break;
        }

        // control_stop used to define a mutation for whether it has a connection below, which is what old
        // scratch-blocks relies on to determine if there is another conneciton below or not. Spork does not define
        // this mutation and relies only on the STOP_OPTION field. We will generate the mutation if it's missing so
        // that a "stop other scripts in sprite" block doesn't cause the workspace to fail to load.
        case 'control_stop': {
          if (!block.mutation) {
            const fields = block.fields;
            const field = isObject(fields) ? fields.STOP_OPTION : undefined;
            const stopOption = isArray(field) ? field[0] : null;
            const hasNext = stopOption === 'other scripts in sprite' || stopOption === 'other scripts in stage';
            if (hasNext) {
              log(`(spork) generating mutation on control_stop block ${blockId}`);
              block.mutation = {
                tagName: 'mutation',
                hasnext: hasNext ? 'true' : 'false',
                children: []
              };
            }
          }
          break;
        }
      }
    }
  };

  const fixCommentInPlace = (id: string, comment: unknown): void => {
    if (!isObject(comment)) {
      throw new Error('comment is not an object');
    }

    const text = comment.text;
    if (typeof text !== 'string') {
      throw new Error('comment text is not a string');
    }

    // Scratch requires comments to not exceed 8000 characters.
    // We'll store the excess in .extraText so the text won't be truncated if opened in Sailfish Studio.
    const MAX_LENGTH = 8000;
    if (text.length > MAX_LENGTH) {
      log(`comment ${id} had length ${text.length}`);
      comment.extraText = text.substring(MAX_LENGTH);
      comment.text = text.substring(0, MAX_LENGTH);
    }
  };

  const fixTargetInPlace = (target: JsonObject): void => {
    const costumes = target.costumes;
    if (!isArray(costumes)) {
      throw new Error('costumes is not an array');
    }
    for (let i = costumes.length - 1; i >= 0; i--) {
      const costume = costumes[i];
      if (!isObject(costume)) {
        throw new Error(`costume ${i} is not an object`);
      }

      if (typeof costume.name !== 'string') {
        log(`costume ${i} name was not a string`);
        costume.name = String(costume.name);
      }

      // https://github.com/scratchfoundation/scratch-parser/blob/665f05d739a202d565a4af70a201909393d456b2/lib/sb3_definitions.json#L51
      const knownCostumeFormats = ['png', 'svg', 'jpeg', 'jpg', 'bmp', 'gif'];
      if (typeof costume.dataFormat !== 'string' || !knownCostumeFormats.includes(costume.dataFormat)) {
        if (typeof costume.md5ext === 'string' && costume.md5ext.endsWith('.svg')) {
          log(`costume ${i} is vector, had invalid dataFormat ${String(costume.dataFormat)}`);
          costume.dataFormat = 'svg';
        } else {
          log(`costume ${i} is bitmap, had invalid dataFormat ${String(costume.dataFormat)}`);
          // dataFormat is only really used to detect vector or bitmap, so we don't
          // need to set this to the real format
          costume.dataFormat = 'png';
        }
      }

      if (!('assetId' in costume)) {
        log(`costume ${i} was missing assetId, deleted`);
        costumes.splice(i, 1);
      }
    }
    if (costumes.length === 0) {
      log(`costumes was empty, adding empty costume`);
      costumes.push({
        // Empty SVG costume
        name: 'costume1',
        bitmapResolution: 1,
        dataFormat: 'svg',
        assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
        md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
        rotationCenterX: 0,
        rotationCenterY: 0
      });
    }

    const sounds = target.sounds;
    if (!isArray(sounds)) {
      throw new Error('sounds is not an array');
    }
    for (let i = sounds.length - 1; i >= 0; i--) {
      const sound = sounds[i];
      if (!isObject(sound)) {
        throw new Error(`sound ${i} is not an object`);
      }

      // https://github.com/scratchfoundation/scratch-parser/blob/665f05d739a202d565a4af70a201909393d456b2/lib/sb3_definitions.json#L81
      const knownSoundFormats = ['wav', 'wave', 'mp3'];
      if (typeof sound.dataFormat !== 'string' || !knownSoundFormats.includes(sound.dataFormat)) {
        log(`sound ${i} had invalid dataFormat ${String(sound.dataFormat)}`);
        sound.dataFormat = 'mp3';
      }

      if (typeof sound.name !== 'string') {
        log(`sound ${i} name was not a string`);
        sound.name = String(sound.name);
      }

      if (!('assetId' in sound)) {
        log(`sound ${i} was missing assetId, deleted`);
        sounds.splice(i, 1);
      }
    }

    const blocks = target.blocks;
    if (!isObject(blocks)) {
      throw new Error('blocks is not an object');
    }
    for (const [blockId, block] of Object.entries(blocks)) {
      if (!fixBlockInPlace(blockId, block)) {
        // Logging happens in fixBlockInPlace
        delete blocks[blockId];
      }
    }

    if (!platform.nativelyUnderstandsSpork) {
      fixSporkBackwardsIncompatibilityInPlace(blocks);
    }

    // Comments are not required
    const comments = target.comments;
    if (comments) {
      if (!isObject(comments)) {
        throw new Error('comments is not an object');
      }
      for (const [commentId, comment] of Object.entries(comments)) {
        fixCommentInPlace(commentId, comment);
      }
    }

    const variables = target.variables;
    if (!isObject(variables)) {
      throw new Error('variables is not an object');
    }
    for (const [variableId, variable] of Object.entries(variables)) {
      fixVariableInPlace(variableId, variable);
    }

    const lists = target.lists;
    if (!isObject(lists)) {
      throw new Error('lists is not an object');
    }
    for (const [listId, list] of Object.entries(lists)) {
      fixListInPlace(listId, list);
    }

    if (target.isStage) {
      if (target.layerOrder !== 0) {
        log('stage had invalid layerOrder');
        target.layerOrder = 0;
      }
    } else {
      if (Number(target.layerOrder) < 1) {
        log('sprite had invalid layerOrder');
        target.layerOrder = 1;
      }
    }

    const ROTATION_STYLES = [
      'all around',
      'don\'t rotate',
      'left-right'
    ];
    if (!target.isStage) {
      const rotationStyle = target.rotationStyle;
      if (typeof rotationStyle !== 'string' || !ROTATION_STYLES.includes(rotationStyle)) {
        log(`sprite had invalid rotation style ${String(rotationStyle)}`);
        target.rotationStyle = 'all around';
      }
    }

    if (!target.isStage) {
      const x = target.x;
      if (typeof x !== 'number') {
        log(`target x was ${typeof x}: ${String(x)}`);
        target.x = Number(x) || 0;
      }

      const y = target.y;
      if (typeof y !== 'number') {
        log(`target y was ${typeof y}: ${String(y)}`);
        target.y = Number(y) || 0;
      }
    }
  };

  const fixStageInPlace = (stage: JsonObject): void => {
    // stage's name must match exactly
    if (stage.name !== 'Stage') {
      log(`stage had wrong name: ${String(stage.name)}`);
      stage.name = 'Stage';
    }

    // In vanilla Scratch, "turn video < ... >" with anything that isn't the dropdown allows videoState
    // to be set to something that isn't one of the expected strings. We'll play it safe and default to
    // off.
    const VIDEO_STATES = [
      'on',
      'off',
      'on-flipped'
    ];
    const videoState = stage.videoState;
    if (hasOwn(stage, 'videoState') && (typeof videoState !== 'string' || !VIDEO_STATES.includes(videoState))) {
      log(`stage had invalid videoState: ${String(videoState)}`);
      stage.videoState = 'off';
    }
  };

  const fixProjectInPlace = (project: unknown): JsonObject => {
    if (!isObject(project)) {
      throw new Error('Root JSON is not an object');
    }

    if ('objName' in project) {
      throw new Error('Scratch 2 (sb2) projects not supported');
    }

    if ('name' in project) {
      // Not a project. Just a sprite.
      log('project is a sprite');
      fixTargetInPlace(project);
      return project;
    }

    const targets = project.targets;
    if (!isArray(targets)) {
      throw new Error('targets is not an array');
    }
    if (targets.length < 1) {
      throw new Error('targets is empty');
    }
    for (let i = 0; i < targets.length; i++) {
      log(`checking target ${i}`);
      const target = targets[i];
      if (!isObject(target)) {
        throw new Error('target is not an object');
      }
      fixTargetInPlace(target);
    }

    const allStages = targets.filter((target) => isObject(target) && target.isStage);
    if (allStages.length === 0) {
      log('stage is missing; adding an empty one');
      targets.unshift({
        isStage: true,
        name: 'Stage',
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {},
        currentCostume: 0,
        costumes: [
          {
            name: 'backdrop1',
            dataFormat: 'svg',
            assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
            md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
            rotationCenterX: 240,
            rotationCenterY: 180
          }
        ],
        sounds: [],
        volume: 100,
        layerOrder: 0,
        tempo: 60,
        videoTransparency: 50,
        videoState: 'on',
        textToSpeechLanguage: null
      });
    } else {
      // We will accept the first stage in targets as the real stage
      const firstStageIndex = targets.findIndex((target) => isObject(target) && target.isStage);

      // Stage must be the first target
      if (firstStageIndex !== 0) {
        log(`stage was at wrong index: ${firstStageIndex}`);
        const stage = targets[firstStageIndex];
        targets.splice(firstStageIndex, 1);
        targets.unshift(stage);
      }

      // Remove all the other stages
      for (let i = targets.length - 1; i > 0; i--) {
        const target = targets[i];
        if (isObject(target) && target.isStage) {
          log(`removing extra stage at index ${i}`);
          targets.splice(i, 1);
        }
      }
    }

    // Above checks ensure this invariant holds
    const stage = targets[0];
    if (!isObject(stage)) {
      throw new Error('stage is not an object');
    }
    fixStageInPlace(stage);

    const knownExtensions = getKnownExtensions(project);
    const monitors = project.monitors;
    if (!isArray(monitors)) {
      throw new Error('monitors is not an array');
    }
    project.monitors = monitors.filter((monitor, i) => {
      const opcode = isObject(monitor) ? monitor.opcode : undefined;
      if (typeof opcode !== 'string') {
        throw new Error(`monitor ${i} opcode is not a string`);
      }
      const extension = opcode.split('_')[0] ?? '';
      if (!knownExtensions.has(extension)) {
        log(`removed monitor ${i} from unknown extension ${extension}`);
        return false;
      }
      return true;
    });

    return project;
  };

  if (typeof data === 'object' && data !== null) {
    // Already parsed.
    return fixProjectInPlace(data);
  } else if (typeof data === 'string') {
    // Need to parse.
    const parsed: unknown = JSON.parse(data);
    return fixProjectInPlace(parsed);
  } else {
    throw new Error('Unable to tell how to interpret input as JSON');
  }
};

/** Extra JSZip load options supported by @sailfish/jszip. */
interface RecoverableLoadOptions extends JSZipType.JSZipLoadOptions {
  recoverCorrupted?: boolean;
  onCorruptCentralDirectory?: (error: unknown) => void;
  onUnrecoverableFileEntry?: (error: unknown) => void;
}

/**
 * Fix a compressed .sb3, .sprite3 or .zip file.
 *
 * @param data A compressed .sb3 file.
 * @param options Optional behaviour controls.
 * @returns A promise that resolves to a fixed compressed .sb3 file.
 */
export const fixZip = async (
  data: ArrayBuffer | Uint8Array | Blob,
  options: Options = {}
): Promise<Uint8Array> => {
  const log = (message: string): void => {
    options.logCallback?.(message);
  };

  // JSZip is not a small library, so we'll load it somewhat lazily.
  const {default: JSZip} = await import('@sailfish/jszip');

  const loadOptions: RecoverableLoadOptions = {
    recoverCorrupted: true,
    onCorruptCentralDirectory: (error: unknown): void => {
      log(`zip had corrupt central directory: ${String(error)}`);
    },
    onUnrecoverableFileEntry: (error: unknown): void => {
      log(`zip had unrecoverable file entry: ${String(error)}`);
    }
  };

  const zip = await JSZip.loadAsync(data, loadOptions);

  // Remove any unreadable files from the zip. This can notably happen if the compressed data in the zip was
  // corrupted, which would make the uncompressed data size field not match. Scratch/JSZip will refuse to
  // keep loading the project if that happens. If we remove the asset, at least there's a chance it can now
  // be downloaded from the asset server instead.
  for (const [relativePath, file] of Object.entries(zip.files)) {
    if (file.dir) {
      continue;
    }

    if (/(?:project|sprite)\.json/.test(relativePath) || /[0-9a-f]{32}\./.test(relativePath)) {
      try {
        // If the file is corrupt, this will throw.
        await file.async('uint8array');
      } catch (error) {
        log(`zip had unreadable file ${relativePath}: ${String(error)}`);
        zip.remove(relativePath);
      }
    } else {
      log(`zip had extraneous file ${relativePath}`);
      zip.remove(relativePath);
    }
  }

  // json is not guaranteed to be stored in the root.
  const jsonFile = zip.file(/(?:project|sprite)\.json/)[0];
  if (!jsonFile) {
    throw new Error('Could not find project.json or sprite.json.');
  }

  const jsonText = await jsonFile.async('text');
  const fixedJSON = fixJSON(jsonText, options);
  const newProjectJSONText = JSON.stringify(fixedJSON);
  zip.file(jsonFile.name, newProjectJSONText);

  // By default, JSZip will use the current date as the modified timestamp, which would generated zips non-deterministic.
  const date = new Date('Thu, 14 Mar 2024 00:00:00 GMT');
  for (const file of Object.values(zip.files)) {
    file.date = date;
  }

  const compressed = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE'
  });
  return compressed;
};

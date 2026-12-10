'use strict';

// The preload API (spec section 4.2): the page's one way to the engines. Each call
// below goes to the main process on one channel, with its name and its argument,
// and the main process checks both (app/main/api.js) and answers only the app's
// own page (app/main/shell.js). Nothing else is exposed. The preload runs
// sandboxed, so it requires only electron, and keeps its own copy of the names,
// which a test compares with the main process's.

const { contextBridge, ipcRenderer } = require('electron');

const CHANNEL = 'court-bundler:call';
const CALLS = [
  'chooseMatter',
  'chooseFiles',
  'openMatter',
  'recordMatterEvent',
  'openUsers',
  'switchUser',
  'buildBundle',
  'proposeOrder',
  'buildExhibitSet',
  'runCheck',
  'showBuild',
  'readDeadlines',
  'recordProposal',
  'confirmDeadline',
  'directDeadline',
  'recordExtension',
  'addCalendarRow',
  'panelFacts',
  'licences',
  'profile',
];

const api = {};
for (const name of CALLS) api[name] = (arg) => ipcRenderer.invoke(CHANNEL, name, arg);

contextBridge.exposeInMainWorld('courtBundler', Object.freeze(api));

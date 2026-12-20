/**
 * Space Cat Map Importer.
 *
 * Space Cat Map Builder writes a map as one archive (`*.scmap.zip`): the picture, a scene for
 * every Foundry data model, and `map.json` saying which is which. This module takes such an
 * archive, uploads the picture, writes its real path into the scene and creates the scene.
 *
 * Works on Foundry 12, 13 and 14. Wherever the API differs between them, the code below asks
 * what is there instead of assuming a version.
 */
import { unzip } from './zip.mjs';

const ID = 'space-cat-map-importer';
const FORMAT = 'scmb-map/1';
const MIME = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

const t = (key, data) => (data ? game.i18n.format(`SCMI.${key}`, data) : game.i18n.localize(`SCMI.${key}`));
const picker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
const cleanFolder = (s) =>
  String(s ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..')
    .join('/');

// --- the import itself ---------------------------------------------------------------------

/** Creates every folder of the path that is not there yet. */
async function ensureFolder(folder) {
  const FP = picker();
  let path = '';
  for (const part of folder.split('/')) {
    path = path ? `${path}/${part}` : part;
    try {
      await FP.createDirectory('data', path, { notify: false });
    } catch (err) {
      // Already there: that is what was wanted. Anything else shows up at upload.
      if (!/EEXIST|exist/i.test(String(err?.message ?? err))) console.debug(`${ID} | createDirectory ${path}:`, err);
    }
  }
}

/** Every string equal to `from`, anywhere in the document, becomes `to`. */
function replaceDeep(node, from, to) {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (node[i] === from) node[i] = to;
      else if (node[i] && typeof node[i] === 'object') replaceDeep(node[i], from, to);
    }
  } else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) {
      if (node[k] === from) node[k] = to;
      else if (node[k] && typeof node[k] === 'object') replaceDeep(node[k], from, to);
    }
  }
}

/** Reads and checks an archive without touching the world. */
export async function readArchive(file) {
  const files = await unzip(await file.arrayBuffer());
  const raw = files.get('map.json');
  if (!raw) throw new Error(t('NotArchive'));
  const manifest = JSON.parse(new TextDecoder().decode(raw));
  if (manifest.format !== FORMAT) throw new Error(t('BadFormat', { format: String(manifest.format) }));

  const generation = game.release?.generation ?? Number(String(game.version).split('.')[0]);
  const fitting = (manifest.scenes ?? []).filter((s) => s.minGeneration <= generation && files.has(s.file));
  fitting.sort((a, b) => b.minGeneration - a.minGeneration);
  if (!fitting.length) throw new Error(t('NoScene'));

  // The name comes from a file somebody handed over: keep only the name itself.
  const imageName = String(manifest.image ?? '').split(/[\\/]/).pop();
  const image = files.get(manifest.image);
  if (!image || !imageName) throw new Error(t('NoImage'));

  const scene = JSON.parse(new TextDecoder().decode(files.get(fitting[0].file)));
  return { manifest, scene, image, imageName };
}

/**
 * Imports one archive.
 * @param {File|Blob} file
 * @param {{folder?: string, activate?: boolean, navigation?: boolean}} [options]
 * @returns {Promise<Scene>}
 */
export async function importArchive(file, options = {}) {
  if (!game.user.isGM) throw new Error(t('GMOnly'));
  const { manifest, scene, image, imageName } = await readArchive(file);
  const folder = cleanFolder(options.folder ?? game.settings.get(ID, 'folder')) || 'maps';

  await ensureFolder(folder);
  const ext = imageName.split('.').pop().toLowerCase();
  const upload = new File([image], imageName, { type: MIME[ext] ?? 'application/octet-stream' });
  const result = await picker().upload('data', folder, upload, {}, { notify: false });
  const path = result?.path ?? `${folder}/${imageName}`;

  replaceDeep(scene, manifest.placeholder, path);
  delete scene._id;
  scene.navigation = options.navigation ?? game.settings.get(ID, 'navigation');
  scene.flags = { ...(scene.flags ?? {}), [ID]: { type: manifest.type, seed: manifest.seed, template: manifest.template } };

  // Embedded ids are kept: in v14 the scene refers to its level by id.
  const created = await Scene.implementation.create(scene, { keepEmbeddedIds: true });
  try {
    const thumb = await created.createThumbnail();
    if (thumb?.thumb) await created.update({ thumb: thumb.thumb });
  } catch (err) {
    console.debug(`${ID} | thumbnail:`, err);
  }
  if (options.activate ?? game.settings.get(ID, 'activate')) await created.view();
  return created;
}

/** Imports several archives one after another, telling the GM how each went. */
export async function importArchives(files, options = {}) {
  const made = [];
  for (const file of files) {
    try {
      ui.notifications.info(t('Working', { name: file.name }));
      // Only the last scene is opened, so that the GM is not thrown from scene to scene.
      const last = file === files[files.length - 1];
      const scene = await importArchive(file, { ...options, activate: last ? options.activate : false });
      made.push(scene);
      ui.notifications.info(t('Done', { name: scene.name, walls: scene.walls.size, lights: scene.lights.size }));
    } catch (err) {
      console.error(`${ID} |`, err);
      ui.notifications.error(t('Failed', { file: file.name, error: err?.message ?? String(err) }), { permanent: true });
    }
  }
  return made;
}

// --- the dialog ----------------------------------------------------------------------------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Files dropped on the dialog, on top of the ones picked in the file field. */
let dropped = [];

function wireForm(form) {
  const zone = form.querySelector('.scmi-drop');
  const list = form.querySelector('.scmi-list');
  const input = form.querySelector('input[type=file]');
  const show = () => {
    list.textContent = [...input.files, ...dropped].map((f) => f.name).join(', ');
  };
  input.addEventListener('change', show);
  for (const type of ['dragenter', 'dragover']) {
    zone.addEventListener(type, (e) => {
      e.preventDefault();
      zone.classList.add('over');
    });
  }
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('over');
    dropped.push(...[...(e.dataTransfer?.files ?? [])].filter((f) => /\.zip$/i.test(f.name)));
    show();
  });
}

export async function openDialog() {
  if (!game.user.isGM) return ui.notifications.warn(t('GMOnly'));
  dropped = [];
  const content = `
    <div class="scmi-form">
      <p>${esc(t('Intro'))}</p>
      <label>${esc(t('Files'))}
        <div class="scmi-drop">
          <input type="file" name="files" accept=".zip,application/zip" multiple />
          <div>${esc(t('Drop'))}</div>
          <div class="scmi-list"></div>
        </div>
      </label>
      <label>${esc(t('Folder'))}
        <input type="text" name="folder" value="${esc(game.settings.get(ID, 'folder'))}" />
      </label>
      <label class="scmi-check"><input type="checkbox" name="activate" ${game.settings.get(ID, 'activate') ? 'checked' : ''} /> ${esc(t('Activate'))}</label>
      <label class="scmi-check"><input type="checkbox" name="navigation" ${game.settings.get(ID, 'navigation') ? 'checked' : ''} /> ${esc(t('Navigation'))}</label>
    </div>`;

  const read = (root) => ({
    files: [...(root.querySelector('input[name=files]')?.files ?? []), ...dropped],
    folder: cleanFolder(root.querySelector('input[name=folder]')?.value) || 'maps',
    activate: !!root.querySelector('input[name=activate]')?.checked,
    navigation: !!root.querySelector('input[name=navigation]')?.checked,
  });

  // The form appears a moment after the dialog is asked for; the drop zone is wired up then.
  const started = Date.now();
  const wait = () => {
    const form = [...document.querySelectorAll('.scmi-form')].find((f) => !f.dataset.wired);
    if (form) {
      form.dataset.wired = '1';
      wireForm(form);
    } else if (Date.now() - started < 3000) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);

  let picked = null;
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2) {
    picked = await DialogV2.wait({
      window: { title: t('Title') },
      position: { width: 460 },
      content,
      rejectClose: false,
      buttons: [
        // The button sits in the dialog's form in every version; the other arguments differ.
        { action: 'import', label: t('Import'), icon: 'fa-solid fa-file-import', default: true, callback: (_event, button) => read(button.form ?? document) },
        { action: 'cancel', label: t('Cancel'), callback: () => null },
      ],
    });
  } else {
    picked = await Dialog.wait({
      title: t('Title'),
      content,
      buttons: {
        import: { label: t('Import'), callback: (html) => read(html[0] ?? html) },
        cancel: { label: t('Cancel'), callback: () => null },
      },
      default: 'import',
      close: () => null,
    });
  }
  if (!picked || typeof picked !== 'object') return [];
  if (!picked.files.length) {
    ui.notifications.warn(t('NoFiles'));
    return [];
  }
  await game.settings.set(ID, 'folder', picked.folder);
  await game.settings.set(ID, 'activate', picked.activate);
  await game.settings.set(ID, 'navigation', picked.navigation);
  return importArchives(picked.files, picked);
}

// --- hooks ---------------------------------------------------------------------------------

Hooks.once('init', () => {
  game.settings.register(ID, 'folder', {
    name: 'SCMI.SettingFolder',
    hint: 'SCMI.SettingFolderHint',
    scope: 'world',
    config: true,
    type: String,
    default: 'maps/space-cat',
  });
  game.settings.register(ID, 'activate', { scope: 'world', config: false, type: Boolean, default: true });
  game.settings.register(ID, 'navigation', { scope: 'world', config: false, type: Boolean, default: true });
});

Hooks.once('ready', () => {
  const mod = game.modules.get(ID);
  if (mod) mod.api = { openDialog, importArchive, importArchives, readArchive };
});

/** A button at the top of the Scenes sidebar tab. `html` is jQuery up to v12, an element after. */
Hooks.on('renderSceneDirectory', (_app, html) => {
  if (!game.user?.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('.scmi-open')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'scmi-open';
  button.innerHTML = `<i class="fa-solid fa-map"></i> ${esc(t('Button'))}`;
  button.addEventListener('click', () => void openDialog());
  const host = root.querySelector('.header-actions') ?? root.querySelector('.directory-header') ?? root;
  if (host.classList.contains('header-actions')) host.after(button);
  else host.prepend(button);
});

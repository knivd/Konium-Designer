/**
 * Preferences › Schematic › Device Sheets: folders of reusable sheets (device sheets). Place ›
 * Device Sheet Symbol lists their sheets.
 *
 * A device sheet is an ordinary schematic document in such a folder, and it is edited there
 * (26.244): opened from its folder (the Open button beside the folder's sheets, or Edit Device
 * Sheet on its symbol) it is a document of its own that saves back to its file. When it is
 * saved, the copy each open project holds of it follows, so the designs that use it compile
 * with it as it now is. Inside a project it is read-only while Make Device Sheets in Projects
 * Read-Only is on, as the desktop software has the option.
 *
 * Where the browser gives folders, a folder is remembered by its handle and read again in a
 * later session (once the browser allows it, which may take a click); elsewhere the sheets
 * picked are held for the session.
 */
import { signal } from '@preact/signals';
import { settings, updateSettings } from '../core/settings';
import { count } from '../core/words';
import { collectFromDirectory, ensurePermission, hasFolderAccess, openFiles, type PickedFile } from '../platform/fs';
import { folderReadable, forgetDeviceFolder, rememberDeviceFolder, rememberedDeviceFolders } from '../platform/deviceFolderStore';
import { notify, projects } from './state';

export interface DeviceFolder {
  name: string;
  files: PickedFile[];
  /** The folder on disk (where the browser gives folders). */
  handle?: FileSystemDirectoryHandle;
  /** ask: remembered from an earlier session, the browser wants a click before it is read again. */
  state: 'ready' | 'ask';
}
export const deviceFolders = signal<DeviceFolder[]>([]);

const isSheet = (f: PickedFile) => /\.schdoc$/i.test(f.name);
/** Every device sheet found in the folders this session. */
export const deviceSheetFiles = (): PickedFile[] => deviceFolders.value.flatMap((f) => f.files.filter(isSheet));
export const isDeviceSheet = (name: string): boolean => deviceSheetFiles().some((f) => f.name.toLowerCase() === name.toLowerCase());
/** A device sheet's file by its name (the first folder that has it). */
export const deviceSheetFile = (name: string): PickedFile | undefined => deviceSheetFiles().find((f) => f.name.toLowerCase() === name.toLowerCase());

function put(folder: DeviceFolder): void {
  deviceFolders.value = [...deviceFolders.value.filter((f) => f.name !== folder.name), folder].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
  if (!settings.schDeviceFolders.includes(folder.name)) updateSettings({ schDeviceFolders: [...settings.schDeviceFolders, folder.name] });
}
const sheetsIn = async (dir: FileSystemDirectoryHandle): Promise<PickedFile[]> =>
  (await collectFromDirectory(dir, 4)).filter(isSheet).sort((a, b) => (a.path ?? a.name).localeCompare(b.path ?? b.name, 'en', { numeric: true, sensitivity: 'base' }));

let restored = false;
/** The folders remembered from earlier sessions: read now where the browser still allows it, else waiting for a click. */
export async function restoreDeviceFolders(): Promise<void> {
  if (restored) return;
  restored = true;
  for (const r of await rememberedDeviceFolders()) {
    if (deviceFolders.value.some((f) => f.name === r.name)) continue;
    if (await folderReadable(r.handle)) put({ name: r.name, handle: r.handle, files: await sheetsIn(r.handle).catch(() => []), state: 'ready' });
    else put({ name: r.name, handle: r.handle, files: [], state: 'ask' });
  }
}

/** A remembered folder the browser wants a click for: ask, then read it. */
export async function allowDeviceFolder(name: string): Promise<boolean> {
  const f = deviceFolders.value.find((x) => x.name === name);
  if (!f?.handle) return false;
  if (!(await ensurePermission(f.handle, 'read'))) { notify(`The browser did not allow ${name}.`, 'error'); return false; }
  put({ name, handle: f.handle, files: await sheetsIn(f.handle).catch(() => []), state: 'ready' });
  return true;
}

/** Read a folder again: sheets added, changed or taken away outside Konium Designer. */
export async function refreshDeviceFolder(name: string): Promise<void> {
  const f = deviceFolders.value.find((x) => x.name === name);
  if (!f?.handle || f.state !== 'ready') return;
  const files = await sheetsIn(f.handle).catch(() => null);
  if (!files) { notify(`${name} could not be read.`, 'error'); return; }
  put({ ...f, files });
  notify(`${name}: ${count(files.length, 'device sheet')}`);
}

export async function addDeviceFolder(): Promise<void> {
  let folder: DeviceFolder | null = null;
  if (hasFolderAccess()) {
    try {
      const dir = await (window as unknown as { showDirectoryPicker(o?: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ id: 'konium-device-sheets', mode: 'read' });
      folder = { name: dir.name, handle: dir, files: await sheetsIn(dir), state: 'ready' };
      await rememberDeviceFolder({ name: dir.name, handle: dir });
    } catch (e) { if ((e as DOMException).name === 'AbortError') return; throw e; }
  } else {
    const files = (await openFiles()).filter(isSheet);
    if (!files.length) return;
    folder = { name: `${count(files.length, 'sheet')} (this session)`, files, state: 'ready' };
  }
  put(folder);
  notify(`${folder.name}: ${count(folder.files.length, 'device sheet')}`);
}

export function removeDeviceFolder(name: string): void {
  deviceFolders.value = deviceFolders.value.filter((f) => f.name !== name);
  updateSettings({ schDeviceFolders: settings.schDeviceFolders.filter((n) => n !== name) });
  void forgetDeviceFolder(name);
}

/**
 * A device sheet was saved (the document `name`, to the file `handle` when it has one): the
 * folder's copy of it and the copy each open project holds follow, so that Place › Device
 * Sheet Symbol and the designs that use the sheet have it as it now is. True when it was a
 * device sheet of the folders.
 */
export async function deviceSheetSaved(name: string, bytes: Uint8Array, handle?: FileSystemFileHandle): Promise<boolean> {
  const want = name.toLowerCase();
  let hit = false;
  const next: DeviceFolder[] = [];
  for (const folder of deviceFolders.value) {
    const files: PickedFile[] = [];
    for (const f of folder.files) {
      let same = f.name.toLowerCase() === want;
      // Two folders with a sheet of one name: the one whose file was written
      if (same && handle && f.handle) same = await f.handle.isSameEntry(handle).catch(() => true);
      if (same) hit = true;
      files.push(same ? { ...f, bytes } : f);
    }
    next.push({ ...folder, files });
  }
  if (!hit) return false;
  deviceFolders.value = next;
  for (const p of projects.value) {
    const held = p.files.get(want);
    if (!held) continue;
    // (the project's own document of that name, in its own folder, is not the device sheet)
    if (handle && held.handle && !(await held.handle.isSameEntry(handle).catch(() => true))) continue;
    if (!handle && p.prj.documents.some((d) => (d.split(/[\\/]/).pop() ?? d).toLowerCase() === want)) continue;
    p.files.set(want, { ...held, bytes });
  }
  return true;
}

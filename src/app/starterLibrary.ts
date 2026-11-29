/**
 * The starter library among the installed libraries (R22): made when the program starts, and made
 * again when Preferences change how its symbols are drawn or which package a new part comes with.
 * It is not stored with the libraries a user installs: there is nothing in it that the program
 * does not make.
 */
import { settings, settingsChanged } from '../core/settings';
import { installedLibs, installedPcbLibs } from './dialogs/PlacePart';
import { tick } from './state';
import { isStarterLibrary, starterPcbLib, starterSchLibs } from '../model/starter/library';

let started = false;
export function installStarterLibrary(): void {
  if (started) return;
  started = true;
  const symbols = () => {
    const libs = starterSchLibs(settings.starterSymbols, { resistor: settings.starterResistor, capacitor: settings.starterCapacitor, inductor: settings.starterInductor, tantalum: settings.starterTantalum, diode: settings.starterDiode, transistor: settings.starterTransistor });
    installedLibs.value = [...installedLibs.peek().filter((f) => !isStarterLibrary(f.name)), ...libs];
    tick.value = tick.peek() + 1;
  };
  // Made once the window has been drawn: the libraries take about a third of a second to make
  // (the footprints do not change with Preferences: made once)
  setTimeout(() => {
    installedPcbLibs.value = [...installedPcbLibs.peek().filter((f) => !isStarterLibrary(f.name)), starterPcbLib()];
    symbols();
  }, 0);
  settingsChanged.on((patch) => { if (Object.keys(patch).some((k) => k.startsWith('starter'))) symbols(); });
}

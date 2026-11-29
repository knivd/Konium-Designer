/**
 * Every package of the starter library that is one footprint under its own name: the surface-mount
 * packages kinds of part share, the through-hole ones, the pin headers, the makers' connectors
 * and the board parts.
 */
import { SHARED_PACKAGES, type SharedPackage } from './packages';
import { BOARD_PACKAGES, CONNECTOR_PACKAGES, HEADER_PACKAGES, LEADED_PACKAGES } from './throughHole';

export const ALL_PACKAGES: SharedPackage[] = [...SHARED_PACKAGES, ...LEADED_PACKAGES, ...HEADER_PACKAGES, ...CONNECTOR_PACKAGES, ...BOARD_PACKAGES];

const BY_NAME = new Map<string, SharedPackage>();
for (const p of ALL_PACKAGES) for (const n of [p.name, ...p.also]) if (!BY_NAME.has(n.toUpperCase())) BY_NAME.set(n.toUpperCase(), p);

/** A package by its name, or by one of the names it also goes by. */
export const packageNamed = (name: string): SharedPackage | undefined => BY_NAME.get(name.trim().toUpperCase());

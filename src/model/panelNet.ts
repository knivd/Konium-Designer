/**
 * A panel copy's net (model/panel.ts): it has a name of its own (B2-GND), so nothing asks for a
 * connection between two boards of a panel, and it carries the name of the board's net it stands
 * for, which is the name a rule, a class or a pair knows it by.
 */
import type { PropertyBag } from '../formats/altium/props';

/** The property a panel copy's net carries: the name of the board's net it stands for. */
export const PANEL_NET = 'KONIUMPANELNET';
/** The name a rule knows a net by: a panel copy's net answers to the board's own. */
export const ruleNetName = (n: { name: string; bag: PropertyBag } | undefined): string => (n ? n.bag.get(PANEL_NET) || n.name : '');

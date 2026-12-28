/**
 * The Example Documents Plugin: Documents to try the editors with. Each one is a Document file in `project/`, so the
 * examples are data, not code: open that folder as the Project (File › Open Folder…), change them in the app and
 * Save. The host app adds this Plugin only to development builds (apps/desktop/src/main.ts), so a release has none.
 */
import type { DocumentTemplate, Json } from '@chimerikal/plugin-api';
import basics from '../project/Basics.py?raw';
import nested from '../project/Nested data.py?raw';
import creatures from '../project/Creature evolutions.py?raw';
import creaturesView from '../project/Creature evolutions.py.view.json';
import skills from '../project/RPG skill tree.py?raw';
import skillsView from '../project/RPG skill tree.py.view.json';
import courses from '../project/Course prerequisites.py?raw';
import orders from '../project/Order states.py?raw';
import ordersView from '../project/Order states.py.view.json';
import scene from '../project/Sample scene.scene.json';
import guide from '../project/Field guide.md?raw';
import moons from '../project/images/moons-e3dae4e487cf.svg?raw';
import strider from '../project/Strider.3d.json';
import notes from '../project/Notes.txt?raw';

/** The model of the 3D scene, by the reference the scene has for it. */
const models = import.meta.glob<string>('../project/files/*.glb', { query: '?url&inline', import: 'default', eager: true });
const model = (): Record<string, Blob> =>
  Object.fromEntries(Object.entries(models).map(([path, url]) => [`attachment:files/${path.split('/').pop()!}`, new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))], { type: 'model/gltf-binary' })]));

/** A template from a Document file: each Document made from it gets its own copy of the data. */
const from = (id: string, file: { data: unknown }, attachments?: DocumentTemplate['attachments']): DocumentTemplate => ({ id, data: () => structuredClone(file.data) as Json, ...(attachments ? { attachments } : {}) });
/** A template from a file that is its text, with the settings in the file beside it, if it has some. */
const plain = (id: string, text: string, beside?: { data: unknown }, attachments?: DocumentTemplate['attachments']): DocumentTemplate => ({ id, data: () => ({ text, ...(beside ? { beside: structuredClone(beside.data) as Json } : {}) }), ...(attachments ? { attachments } : {}) });

export const templates: DocumentTemplate[] = [
  plain('examples.basics', basics),
  plain('examples.nested', nested),
  plain('examples.creatures', creatures, creaturesView),
  plain('examples.skills', skills, skillsView),
  plain('examples.courses', courses),
  plain('examples.orders', orders, ordersView),
  from('examples.scene', scene),
  plain('examples.guide', guide, undefined, () => ({ 'attachment:images/moons-e3dae4e487cf.svg': new Blob([moons], { type: 'image/svg+xml' }) })),
  from('examples.strider', strider, model),
  plain('examples.notes', notes),
];

/**
 * The Example Documents Plugin: Documents to try the editors with. Each one is a Document file in `project/`, so the
 * examples are data, not code: open that folder as the Project (File › Open Folder…), change them in the app and
 * Save. The host app adds this Plugin only to development builds (apps/desktop/src/main.ts), so a release has none.
 */
import type { DocumentTemplate, Json } from '@chimerikal/plugin-api';
import basics from '../project/Basics.data.json';
import nested from '../project/Nested data.data.json';
import creatures from '../project/Creature evolutions.data.json';
import skills from '../project/RPG skill tree.data.json';
import courses from '../project/Course prerequisites.data.json';
import orders from '../project/Order states.data.json';
import scene from '../project/Sample scene.scene.json';
import guide from '../project/Field guide.richtext.json';
import moons from '../project/images/moons-e3dae4e487cf.svg?raw';
import notes from '../project/Notes.txt?raw';

/** A template from a Document file: each Document made from it gets its own copy of the data. */
const from = (id: string, file: { data: unknown }, attachments?: DocumentTemplate['attachments']): DocumentTemplate => ({ id, data: () => structuredClone(file.data) as Json, ...(attachments ? { attachments } : {}) });

export const templates: DocumentTemplate[] = [
  from('examples.basics', basics),
  from('examples.nested', nested),
  from('examples.creatures', creatures),
  from('examples.skills', skills),
  from('examples.courses', courses),
  from('examples.orders', orders),
  from('examples.scene', scene),
  from('examples.guide', guide, () => ({ 'attachment:images/moons-e3dae4e487cf.svg': new Blob([moons], { type: 'image/svg+xml' }) })),
  from('examples.notes', { data: { text: notes } }),
];

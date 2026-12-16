// Colony Sheet layout: one tab per table, row 1 = column names (docs/FRAMEWORK.md §3).
// The app finds columns by these names, so don't rename them in the Sheet.

export const SCHEMA_VERSION = 1;

// Audit columns on every data table. `archived_at` set = row is archived (soft delete).
const AUDIT = ['archived_at', 'archived_by', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version'];

export const TABS = {
  cages: [
    'id', 'cage_id', 'contact', 'sex_num', 'strain', 'dob', 'wean_date', 'genotype', 'tbg', 'protocol',
    'room', 'rack', 'column', 'notes', 'parent_cage_id', 'litter_id', 'source_photo', ...AUDIT,
  ],
  animals: ['id', 'cage_row_id', 'ear_tag', 'sex', 'dob', 'genotype_result', ...AUDIT],
  matings: [
    'id', 'cage_id', 'start_date', 'moc', 'foc', 'male_genotype', 'female_genotype', 'lineage_note', 'contact', ...AUDIT,
  ],
  litters: ['id', 'mating_id', 'litter_no', 'dob', 'weaned_on', 'contact', 'strain', 'genotype', ...AUDIT],
  contacts: ['id', 'name', 'aliases'],
  events: ['at', 'user', 'table', 'row_id', 'action', 'changes_json'], // append-only audit log
  meta: ['key', 'value'],
};

export const MANUAL_EDIT_WARNING =
  "Edited by the Falkner Colony app. Don't insert, delete, sort or reorder rows by hand, and don't rename the column names in row 1.";

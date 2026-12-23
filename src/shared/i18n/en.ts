import type { Messages } from './es';

export const en: Messages = {
  tagline: 'Your notes, in your files.',
  openVault: 'Open a folder',
  openVaultHint: 'Use a folder that already holds Markdown notes.',
  createVault: 'Create a vault',
  createVaultHint: 'Choose a name and a place for the new folder.',
  recentVaults: 'Recent vaults',
  noRecentVaults: 'Vaults you open will appear here.',
  forgetVault: (name) => `Remove ${name} from the list`,
  language: 'Language',
  closeVault: 'Switch vault',
  loading: 'Reading the vault…',
  noteCount: (count) => (count === 1 ? '1 note' : `${count.toLocaleString('en')} notes`),
  emptyVault: 'This vault has no notes yet.',
  unreadableFolders: (count) =>
    count === 1 ? '1 folder could not be read.' : `${count} folders could not be read.`,
  dismiss: 'Dismiss notice',
  dialogPick: 'Open vault',
  dialogCreate: 'Create vault',
  dialogNewName: 'My vault',
  errors: {
    'invalid-request': 'The request is not valid.',
    'vault-not-found': 'The folder no longer exists or has moved.',
    'vault-not-readable': 'You do not have permission to read that folder.',
    'vault-already-exists': 'Something with that name already exists. Choose another.',
    'vault-not-created': 'The folder could not be created there.',
    unexpected: 'Something unexpected went wrong.',
  },
};

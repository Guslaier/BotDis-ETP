// The invite link used until the server's own link has loaded. Same permissions as
// src/helpers/botPermissions.js; test/botPermissions.test.js fails if the two drift apart.
export const DEFAULT_CLIENT_ID = '1525402020096249856';
export const INVITE_PERMISSIONS = '274881137664';
export const DEFAULT_INVITE_URL = `https://discord.com/oauth2/authorize?client_id=${DEFAULT_CLIENT_ID}&permissions=${INVITE_PERMISSIONS}&scope=bot%20applications.commands`;

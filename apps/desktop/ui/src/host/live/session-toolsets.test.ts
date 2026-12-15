/* The toolsets a Session tab session is created with: the blanks toolset only for a governed step, and only when the plugin the app
   talks to has blanks (an older plugin does not know the toolset, and the engine refuses a name it does not know). */
import { describe, expect, it } from 'vitest';
import { capabilitiesFrom } from './capabilities';
import type { CapsInput } from './capabilities';
import { toolsetsFor } from './session-controls';

const caps = (plugin: readonly string[]) => capabilitiesFrom({ runtime: { session_create: { parameters: ['cwd', 'toolsets'] } }, unavailable: {}, plugin: { capabilities: plugin }, folder: null, session: null, started: false } as unknown as CapsInput);

describe('the toolsets of a new session', () => {
  it('a plugin with blanks gives a governed step the blanks toolset, and Full access only boopis', () => {
    expect(toolsetsFor('supervised', caps(['blank.fill', 'blank.list']))).toEqual(['boopis', 'boopis_blanks']);
    expect(toolsetsFor('auto', caps(['blank.list']))).toEqual(['boopis', 'boopis_blanks']);
    expect(toolsetsFor('full', caps(['blank.list']))).toEqual(['boopis']);
  });
  it('a plugin older than the app (no blank.list in its describe) gets only boopis, whatever the step', () => {
    expect(toolsetsFor('supervised', caps(['blank.fill']))).toEqual(['boopis']);
    expect(toolsetsFor('auto_edits', caps([]))).toEqual(['boopis']);
  });
});

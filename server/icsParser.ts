export interface ParsedIcsEvent {
  title: string;
  startIso: string;
  endIso: string;
  location?: string;
  description?: string;
  source: 'canvas-ics' | 'outlook-ics' | 'ics';
}

function parseIcsDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/^TZID=[^:]+:/i, '');
  // Match YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const dtMatch = cleaned.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (dtMatch) {
    const [, y, m, d, hh, mm, ss, z] = dtMatch;
    const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}${z ? 'Z' : ''}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  // Match all-day YYYYMMDD
  const dateOnlyMatch = cleaned.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return `${y}-${m}-${d}T09:00:00.000Z`;
  }
  return null;
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

export function parseIcsCalendar(icsText: string): ParsedIcsEvent[] {
  if (!icsText || icsText.length > 2_000_000) return [];

  // Unfold RFC 5545 folded lines (CRLF/LF followed by space or tab)
  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const isCanvas = /instructure|canvas/i.test(icsText);
  const isOutlook = /microsoft|outlook/i.test(icsText);
  const detectedSource: ParsedIcsEvent['source'] = isCanvas
    ? 'canvas-ics'
    : isOutlook
      ? 'outlook-ics'
      : 'ics';

  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let current: Partial<ParsedIcsEvent> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true;
      current = { source: detectedSource };
      continue;
    }
    if (trimmed === 'END:VEVENT') {
      if (inEvent && current.title && current.startIso) {
        const endIso =
          current.endIso ||
          new Date(new Date(current.startIso).getTime() + 60 * 60 * 1000).toISOString();
        events.push({
          title: current.title.slice(0, 240),
          startIso: current.startIso,
          endIso,
          location: current.location?.slice(0, 200),
          description: current.description?.slice(0, 2000),
          source: detectedSource,
        });
      }
      inEvent = false;
      current = {};
      if (events.length >= 120) break;
      continue;
    }

    if (!inEvent) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const valuePart = line.slice(colonIdx + 1);
    const baseKey = keyPart.split(';')[0];

    if (baseKey === 'SUMMARY') {
      current.title = unescapeIcsText(valuePart);
    } else if (baseKey === 'DTSTART') {
      const parsed = parseIcsDate(valuePart);
      if (parsed) current.startIso = parsed;
    } else if (baseKey === 'DTEND') {
      const parsed = parseIcsDate(valuePart);
      if (parsed) current.endIso = parsed;
    } else if (baseKey === 'LOCATION') {
      current.location = unescapeIcsText(valuePart);
    } else if (baseKey === 'DESCRIPTION') {
      current.description = unescapeIcsText(valuePart);
    }
  }

  return events;
}

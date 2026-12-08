export function romeParts(date) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
}
export function romeStart(date, hour) {
  const [year, month, day] = date.split("-").map(Number),
    desired = Date.UTC(year, month - 1, day, hour);
  let value = desired;
  for (let i = 0; i < 3; i++) {
    const p = romeParts(new Date(value));
    value += desired - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  }
  return new Date(value).toISOString();
}
// Compare UTC instants for expiry; advance slots using Rome calendar dates, never UTC weeks.
export function departureExpiry(starts_at) {
  return new Date(Date.parse(starts_at) + 3600000).toISOString();
}
export function bookingCutoff(now) {
  return new Date(now.getTime() - 3600000).toISOString();
}
export function agendaSlots(now = new Date()) {
  const p = romeParts(now),
    start = Date.UTC(+p.year, +p.month - 1, +p.day),
    slots = [];
  // Include yesterday's 23:00 departure until local midnight (its exclusive expiry).
  for (let day = -1; slots.length < 14; day++) {
    const local = new Date(start + day * 86400000).toISOString().slice(0, 10);
    for (const hour of [21, 23]) {
      const starts_at = romeStart(local, hour),
        expires_at = departureExpiry(starts_at);
      if (expires_at > now.toISOString() && slots.length < 14)
        slots.push({ slot: `${local}/${hour}:00`, starts_at, expires_at });
    }
  }
  return slots;
}

// Date-based proposals expire at the following Rome midnight, including DST days.
export function agendaDays(now = new Date()) {
  const p = romeParts(now),
    start = Date.UTC(+p.year, +p.month - 1, +p.day);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const next = new Date(start + (i + 1) * 86400000).toISOString().slice(0, 10);
    return { date, starts_at: romeStart(date, 0), expires_at: romeStart(next, 0) };
  });
}

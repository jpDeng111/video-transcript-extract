(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HistoryCalendar = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const formatters = new Map();
  function parseDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) throw new Error("Invalid date");
    const date = new Date(`${value}T12:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error("Invalid date");
    return date;
  }
  function shiftDay(day, amount) {
    const date = parseDay(day); date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  }
  function dateKey(value, timeZone = "Asia/Shanghai") {
    let formatter = formatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      if (formatters.size >= 32) formatters.delete(formatters.keys().next().value);
      formatters.set(timeZone, formatter);
    }
    const parts = formatter.formatToParts(new Date(value));
    const get = type => parts.find(part => part.type === type).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  }
  function calendarRange(month, today) {
    parseDay(`${month}-01`); parseDay(today);
    const last = new Date(`${month}-01T12:00:00Z`); last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const anchor = month === today.slice(0, 7) ? today : last.toISOString().slice(0, 10);
    const weekday = (parseDay(anchor).getUTCDay() + 6) % 7;
    const end = shiftDay(anchor, 6 - weekday);
    return { from: shiftDay(end, -111), to: end };
  }
  function heatLevel(count) { return count >= 7 ? 4 : count >= 4 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0; }
  return { parseDay, shiftDay, dateKey, calendarRange, heatLevel };
});

// Starting data. Used when no Google Sheet is connected (local mode), and to
// seed the Sheet the first time. After that, the Sheet is the source of truth.
window.SEED = {
  plans: [
    {
      id: "ph-barkada-2027",
      title: "Barkada get-together, Philippines",
      place: "Amihan Shores, Cabangan, Zambales (or Metro Manila)",
      start: "2026-12-24",
      end: "2027-01-13",
      host: "Gregor",
      description:
        "Gregor is home from Dec 24 (evening) to about Jan 13. Mark the days you can make it, then vote on the options below. Tap a day to cycle: available, maybe, can't.",
      options: [
        { id: "zambales-jan", label: "Zambales: Jan 3 to 5", start: "2027-01-03", end: "2027-01-05", note: "Amihan Shores, Sun to Tue. Mostly weekdays." },
        { id: "zambales-dec", label: "Zambales: Dec 26 to 28", start: "2026-12-26", end: "2026-12-28", note: "Amihan Shores, Sat to Mon. Mostly a weekend." },
        { id: "coel-meetup", label: "Manila meetup with Coel: Jan 10 or 11", start: "2027-01-10", end: "2027-01-11", note: "Coel is in from Cebu Jan 9 to 11. Pick either day." }
      ],
      events: [
        { date: "2026-12-24", label: "Gregor lands (evening)" },
        { date: "2026-12-25", label: "Christmas" },
        { date: "2027-01-01", label: "New Year's Day" },
        { date: "2027-01-03", label: "Jason & wife back in Manila" },
        { date: "2026-12-28", label: "A friend is back in Manila" },
        { date: "2027-01-09", label: "Baptismal at Eastwood" },
        { date: "2027-01-09", label: "Coel in Manila (to Jan 11)" },
        { date: "2027-01-13", label: "Gregor leaves" }
      ],
      constraints: [
        "Zen prefers weekdays.",
        "Jason and his wife are back in Metro Manila from Jan 3.",
        "One friend is back in Manila from Dec 28.",
        "Jan 9: baptismal at Eastwood (Gregor attending).",
        "Coel is in Manila only Jan 9 to 11."
      ]
    }
  ],
  // Starting guesses from what Gregor heard. Each person can open the page,
  // type their name, and fix their own row.
  responses: [
    { plan: "ph-barkada-2027", name: "Gregor", rule: { default: "y", days: { "2026-12-24": "m", "2027-01-09": "m", "2027-01-13": "m" } }, note: "Free the whole trip. Jan 9 is the baptismal." },
    { plan: "ph-barkada-2027", name: "Zen", rule: { weekday: "y", weekend: "m" }, note: "Prefers weekdays. (Filled in by Gregor, please check.)" },
    { plan: "ph-barkada-2027", name: "Jason & wife", rule: { before: "2027-01-03", beforeValue: "n", default: "y", days: { "2027-01-03": "m" } }, note: "Back in Metro Manila Jan 3. (Filled in by Gregor, please check.)" },
    { plan: "ph-barkada-2027", name: "Friend back Dec 28", rule: { before: "2026-12-28", beforeValue: "n", default: "y", days: { "2026-12-28": "m" } }, note: "Back in Manila Dec 28. (Filled in by Gregor, rename me.)" },
    { plan: "ph-barkada-2027", name: "Coel", rule: { default: "n", days: { "2027-01-09": "y", "2027-01-10": "y", "2027-01-11": "y" } }, note: "In Manila from Cebu Jan 9 to 11. (Filled in by Gregor, please check.)" }
  ]
};

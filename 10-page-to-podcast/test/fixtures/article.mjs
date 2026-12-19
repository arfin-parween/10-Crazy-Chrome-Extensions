// An invented article. The blog page fixture is built from it, and the
// Node tests hand it to the background as what extract.js read.
export const ARTICLE = {
  title: "The bakery that tried a four-day week",
  site: "Small Shop Notes",
  url: "https://smallshop.example/2026/11/bakery-four-day-week?utm_source=newsletter#comments",
  paragraphs: [
    "Crumb & Co. is a 40-person bakery in Pune. In March 2026 its owner, Meera Kulkarni, moved everyone to a four-day week for a six-month trial, with no cut in pay.",
    "The ovens still run six days a week. Instead of one crew working long shifts, two crews now share the week, and each person works four days of nine hours.",
    "The numbers after six months were mixed but mostly good. Sick days fell from 31 to 12 over the trial, compared with the same six months a year earlier. Daily output stayed the same, at about 2,400 loaves.",
    "Nobody quit during the trial. In the same period the year before, five people left, and each new baker took about three weeks to train.",
    "It wasn't free. Overtime costs went up by 8 percent, mostly because the Saturday crew was hard to fill and people swapped shifts to cover it. Kulkarni also spends about five hours a week on the schedule, up from one.",
    "Customers mostly didn't notice. A survey of 200 regulars found that 9 out of 10 saw no change, and the rest mentioned the longer Sunday opening hours.",
    "\"We stopped paying for tired people,\" Kulkarni said. \"A tired baker burns a tray and nobody knows why the morning went wrong.\"",
    "She is keeping the four-day week, but she isn't sure it would work for a shop with fewer than 20 people. With a small team, one sick day can still leave a shift empty.",
    "The next test is the delivery team, who still work five days. Kulkarni plans to try a rota for them in January, and she says she will publish the numbers again either way."
  ]
};
ARTICLE.text = ARTICLE.paragraphs.join("\n\n");

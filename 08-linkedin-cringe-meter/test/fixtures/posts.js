// Invented posts for the demo feed. Authors are made-up first names.
// `text` is exactly what the meter should read and send.
module.exports = {
  feed: [
    {
      id: "7001",
      author: "Kabir M.",
      headline: "Senior Synergy Lead",
      text:
        "I'm humbled and honored to announce that I've accepted a new role as Senior Synergy Lead! 🚀\n\n" +
        "3 years ago, I was rejected by 47 companies.\n\n" +
        "Today?\n\n" +
        "I'm living my dream.\n\n" +
        "Here's what nobody tells you:\n\n" +
        "Rejection is just redirection.\n\n" +
        "Agree? 👇\n\n" +
        "#Hustle #Grateful #NewBeginnings #Leadership #Blessed",
      comment: "Congrats Kabir!! So inspiring 🙌 truly well deserved, keep shining"
    },
    {
      id: "7002",
      author: "Ananya R.",
      headline: "Founder, sales coach",
      text:
        "Yesterday my Uber driver taught me more about B2B sales than my MBA ever did.\n\n" +
        "He said: \"Sir, I don't sell rides. I sell arriving.\"\n\n" +
        "I sat in silence for the rest of the trip.\n\n" +
        "We don't sell products.\n\n" +
        "We sell arriving.\n\n" +
        "Comment ARRIVE and I'll send you my free sales playbook."
    },
    {
      id: "7003",
      author: "Tanvi S.",
      headline: "Platform engineer",
      text: "We shipped version 2 of our build cache today. Cold builds on our CI went from 9 minutes to 4. The write-up with the numbers, and the two things that didn't work, is linked in the comments."
    },
    {
      id: "7004",
      author: "Arjun K.",
      headline: "Backend developer",
      text: "This is the clearest explanation of database indexes I've read this year. Worth ten minutes of your time.",
      quoted: {
        author: "Meera J.",
        text: "Indexes are sorted copies of a column with pointers back to the rows. A thread on when they help, and when they make every write slower."
      }
    },
    {
      id: "7005",
      author: "Neil D.",
      headline: "Backend developer",
      text: "I was laid off today along with 200 colleagues. If you're hiring for backend roles in Bengaluru, I'd be grateful for a referral or a message. Thank you for reading."
    },
    {
      id: "7006",
      author: "Riya P.",
      headline: "Designer",
      text: "Congrats on the launch, team!"
    },
    {
      id: "7007",
      author: "Sameer T.",
      headline: "Frontend developer",
      text: "Excited to share that our new <img src=x onerror=\"window.__pwned=1\"> tag component is finally live, and it changes how our whole team builds forms."
    },
    {
      id: "7008",
      author: "Lakshmi V.",
      headline: "Photographer",
      text: null // a photo with no caption
    }
  ],
  // Loaded later, as if the feed grew while scrolling.
  more: [
    {
      id: "7101",
      author: "Farhan A.",
      headline: "Growth hacker",
      text: "Unpopular opinion: you should drink water.\n\nI started drinking 3 litres a day.\n\nMy revenue doubled.\n\nThoughts?"
    },
    {
      id: "7102",
      author: "Divya N.",
      headline: "Data analyst",
      text: "Our team is hiring two data analysts in Pune. The role is mostly SQL and dashboards for the support team. Details and the application form are in the link below."
    }
  ],
  // A block the meter's selectors don't know: for the right-click route.
  unknown:
    "Big news!\n\nI'm thrilled to announce I finished reading a book.\n\nIt changed my life.\n\nAgree?"
};

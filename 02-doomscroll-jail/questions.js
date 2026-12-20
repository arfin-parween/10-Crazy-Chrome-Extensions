// Bail questions. Two kinds:
//  - BANK: hand-written multiple choice (answer = index of the right option)
//  - GENERATORS: random number questions, different every time, so you
//    can't memorise your way out of jail.
// Add your own to BANK, then run `node test/run.mjs` to check them.

const DJ_BANK = [
  // ---------- coding ----------
  { id: "c1", topic: "coding", label: "Python", q: "What does this print?", code: "print([1, 2, 3] * 2)",
    options: ["[2, 4, 6]", "[1, 2, 3, 1, 2, 3]", "TypeError", "[[1, 2, 3], [1, 2, 3]]"], answer: 1,
    explain: "Multiplying a list repeats it. To double each number you need a comprehension." },
  { id: "c2", topic: "coding", label: "JavaScript", q: "What does this print?", code: "console.log(0.1 + 0.2 === 0.3)",
    options: ["true", "false", "undefined", "NaN"], answer: 1,
    explain: "0.1 + 0.2 is 0.30000000000000004 in floating point." },
  { id: "c3", topic: "coding", label: "JavaScript", q: "What does this print?", code: "console.log(typeof null)",
    options: ['"null"', '"undefined"', '"object"', '"number"'], answer: 2,
    explain: "A famous bug from the first version of JavaScript that can never be fixed." },
  { id: "c4", topic: "coding", label: "JavaScript", q: "What does this print?", code: "console.log([1, 2, 3] + [4])",
    options: ["[1, 2, 3, 4]", '"1,2,34"', "[5, 6, 7]", "TypeError"], answer: 1,
    explain: '+ turns both arrays into strings: "1,2,3" + "4".' },
  { id: "c5", topic: "coding", label: "Python", q: "What does this print?", code: "x = [1, 2, 3]\ny = x\ny.append(4)\nprint(len(x))",
    options: ["3", "4", "Error", "None"], answer: 1,
    explain: "y = x doesn't copy the list. Both names point to the same list." },
  { id: "c6", topic: "coding", label: "JavaScript", q: "What does this print?", code: 'console.log("5" + 2, "5" - 2)',
    options: ["7 3", "52 3", "52 NaN", "7 NaN"], answer: 1,
    explain: "+ joins strings, but - only works on numbers, so \"5\" becomes 5." },
  { id: "c7", topic: "coding", label: "Big-O", q: "Binary search on a sorted array of n items takes…",
    options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"], answer: 1,
    explain: "Each step throws away half of what's left." },
  { id: "c8", topic: "coding", label: "Big-O", q: "Two nested loops, each running from 0 to n, take…",
    options: ["O(n)", "O(2n)", "O(n²)", "O(log n)"], answer: 2,
    explain: "n iterations inside n iterations = n × n." },
  { id: "c9", topic: "coding", label: "Data structures", q: "Last in, first out (LIFO) describes a…",
    options: ["Queue", "Stack", "Heap", "Linked list"], answer: 1,
    explain: "Like a stack of plates: you take the one you put on last." },
  { id: "c10", topic: "coding", label: "SQL", q: "Which clause filters groups after GROUP BY?",
    options: ["WHERE", "HAVING", "ORDER BY", "LIMIT"], answer: 1,
    explain: "WHERE filters rows before grouping, HAVING filters the groups." },
  { id: "c11", topic: "coding", label: "Python", q: "What does this print?", code: "print(bool([]))",
    options: ["True", "False", "None", "[]"], answer: 1,
    explain: "Empty containers are falsy in Python." },
  { id: "c12", topic: "coding", label: "Python", q: "What does this print?", code: "print(10 // 3, 10 % 3)",
    options: ["3 1", "3.33 1", "3 0", "4 1"], answer: 0,
    explain: "// is floor division, % is the remainder." },
  { id: "c13", topic: "coding", label: "JavaScript", q: "What does this print?", code: "const a = [3, 1, 10];\na.sort();\nconsole.log(a);",
    options: ["[1, 3, 10]", "[10, 3, 1]", "[1, 10, 3]", "[3, 1, 10]"], answer: 2,
    explain: "sort() compares as strings by default, and \"10\" < \"3\". Use a.sort((x, y) => x - y)." },
  { id: "c14", topic: "coding", label: "Python", q: "What does this print?", code: "def f(x=[]):\n    x.append(1)\n    return len(x)\n\nf()\nprint(f())",
    options: ["1", "2", "0", "Error"], answer: 1,
    explain: "The default list is created once and shared between calls." },
  { id: "c15", topic: "coding", label: "Git", q: "Undo the last commit but keep its changes staged:",
    options: ["git reset --hard HEAD~1", "git revert HEAD", "git reset --soft HEAD~1", "git checkout HEAD~1"], answer: 2,
    explain: "--soft moves the branch back and leaves everything in the staging area." },
  { id: "c16", topic: "coding", label: "HTTP", q: "Which status code means \"Too Many Requests\"?",
    options: ["403", "404", "429", "503"], answer: 2,
    explain: "429 is what rate limiters send back. Ironic, given why you're here." },
  { id: "c17", topic: "coding", label: "Python", q: "What does this print?", code: "print(list(range(2, 10, 3)))",
    options: ["[2, 5, 8]", "[2, 5, 8, 11]", "[3, 6, 9]", "[2, 4, 6, 8]"], answer: 0,
    explain: "Start at 2, step 3, stop before 10." },
  { id: "c18", topic: "coding", label: "JavaScript", q: "What does this print?", code: 'console.log([..."hello"].reverse().join(""))',
    options: ['"hello"', '"olleh"', '["o","l","l","e","h"]', "TypeError"], answer: 1,
    explain: "Spread the string into letters, reverse, join back." },
  { id: "c19", topic: "coding", label: "Big-O", q: "Average time to look up a key in a hash map:",
    options: ["O(1)", "O(log n)", "O(n)", "O(n²)"], answer: 0,
    explain: "The hash points straight at the bucket." },
  { id: "c20", topic: "coding", label: "JavaScript", q: "What does this print?", code: "let i = 0;\nconsole.log(i++ + ++i);",
    options: ["0", "1", "2", "3"], answer: 2,
    explain: "i++ gives 0 (then i is 1), ++i makes it 2 and gives 2. 0 + 2 = 2." },
  { id: "c21", topic: "coding", label: "Python", q: "What does this print?", code: "a, *b = [1, 2, 3]\nprint(b)",
    options: ["2", "[2, 3]", "(2, 3)", "Error"], answer: 1,
    explain: "The starred name collects the rest into a list." },
  { id: "c22", topic: "coding", label: "JavaScript", q: "What does this print?", code: "console.log(NaN === NaN)",
    options: ["true", "false", "NaN", "TypeError"], answer: 1,
    explain: "NaN is the only value not equal to itself. Use Number.isNaN()." },
  { id: "c23", topic: "coding", label: "Python", q: "What does this print?", code: 'print("abc"[::-1])',
    options: ["abc", "cba", "c", "Error"], answer: 1,
    explain: "A step of -1 walks the string backwards." },
  { id: "c24", topic: "coding", label: "Python", q: "What does this print?", code: "print(7 / 2, 7 // 2)",
    options: ["3 3", "3.5 3", "3.5 3.5", "3 3.5"], answer: 1,
    explain: "/ always gives a float in Python 3, // rounds down." },
  { id: "c25", topic: "coding", label: "JavaScript", q: "What does this print?", code: "console.log([] == false)",
    options: ["true", "false", "undefined", "TypeError"], answer: 0,
    explain: "[] becomes \"\", which becomes 0, and false becomes 0. Use === and stay sane." },
  { id: "c26", topic: "coding", label: "SQL", q: "A LEFT JOIN returns…",
    options: ["Only rows that match in both tables", "All rows from the left table, plus matches from the right",
      "All rows from both tables", "Only rows from the right table"], answer: 1,
    explain: "Left rows with no match get NULLs for the right table's columns." },
  { id: "c27", topic: "coding", label: "Python", q: "What does this print?", code: 'd = {"a": 1}\nprint(d.get("b", 0))',
    options: ["None", "0", "KeyError", "1"], answer: 1,
    explain: "get() returns the default instead of raising KeyError." },
  { id: "c28", topic: "coding", label: "JavaScript", q: "What does this print?", code: '["1", "2", "3"].map(parseInt)',
    options: ["[1, 2, 3]", "[1, NaN, NaN]", "[NaN, NaN, NaN]", '["1", "2", "3"]'], answer: 1,
    explain: "map passes the index as parseInt's radix: parseInt(\"2\", 1) and parseInt(\"3\", 2) are NaN." },
  { id: "c29", topic: "coding", label: "Big-O", q: "Merge sort's worst-case time is…",
    options: ["O(n)", "O(n log n)", "O(n²)", "O(log n)"], answer: 1,
    explain: "log n levels of splitting, n work to merge each level." },
  { id: "c30", topic: "coding", label: "Python", q: "What happens?", code: "x = 5\ndef f():\n    x += 1\n    return x\nprint(f())",
    options: ["Prints 6", "Prints 5", "UnboundLocalError", "Prints None"], answer: 2,
    explain: "Assigning to x makes it local inside f, so x += 1 reads it before it exists." },
  { id: "c31", topic: "coding", label: "DSA", q: "In-order traversal of a binary search tree visits values in…",
    options: ["Random order", "Sorted order", "Reverse sorted order", "Level order"], answer: 1,
    explain: "Left subtree, node, right subtree gives the values from smallest to largest." },
  { id: "c32", topic: "coding", label: "DSA", q: "Breadth-first search (BFS) on a graph usually uses a…",
    options: ["Stack", "Queue", "Heap", "Hash map"], answer: 1,
    explain: "A queue visits nodes level by level, in the order they were found." },
  { id: "c33", topic: "coding", label: "DSA", q: "A recursive function with no base case will eventually…",
    options: ["Return None", "Run faster", "Overflow the call stack", "Become a loop"], answer: 2,
    explain: "Every call adds a stack frame, and nothing ever tells it to stop." },
  { id: "c34", topic: "coding", label: "SQL", q: "COUNT(email) differs from COUNT(*) because COUNT(email)…",
    options: ["Counts duplicate emails only", "Ignores rows where email is NULL",
      "Counts only unique emails", "Is always faster"], answer: 1,
    explain: "COUNT(column) skips NULL values, while COUNT(*) counts every row." },
  { id: "c35", topic: "coding", label: "SQL", q: "Which keyword removes duplicate rows from a SELECT result?",
    options: ["UNIQUE", "GROUP", "ONLY", "DISTINCT"], answer: 3,
    explain: "SELECT DISTINCT keeps one copy of each different row." },

  // ---------- stats ----------
  { id: "s1", topic: "stats", label: "Stats", q: "What is the median of 3, 1, 4, 1, 5?",
    options: ["1", "2.8", "3", "4"], answer: 2,
    explain: "Sorted: 1, 1, 3, 4, 5. The middle one is 3." },
  { id: "s2", topic: "stats", label: "Stats", q: "Which is pulled around more by one huge outlier?",
    options: ["Mean", "Median", "Mode", "None of them"], answer: 0,
    explain: "One billionaire walks into a bar and the mean income explodes. The median barely moves." },
  { id: "s3", topic: "stats", label: "Probability", q: "Flip a fair coin twice. Chance of two heads?",
    options: ["1/2", "1/3", "1/4", "2/3"], answer: 2,
    explain: "HH is one of four equally likely outcomes: HH, HT, TH, TT." },
  { id: "s4", topic: "stats", label: "Stats", q: "A correlation of 0 means…",
    options: ["No relationship at all", "No linear relationship", "A perfect negative relationship", "The data is wrong"], answer: 1,
    explain: "y = x² over -5..5 has zero correlation but a perfect (curved) relationship." },
  { id: "s5", topic: "stats", label: "Stats", q: "In a normal distribution, about how much data is within 1 standard deviation of the mean?",
    options: ["50%", "68%", "95%", "99.7%"], answer: 1,
    explain: "The 68–95–99.7 rule: 1, 2 and 3 standard deviations." },
  { id: "s6", topic: "stats", label: "Hypothesis tests", q: "p = 0.03 with α = 0.05. You…",
    options: ["Reject the null hypothesis", "Accept the null hypothesis", "Prove the alternative is true", "Need a bigger α"], answer: 0,
    explain: "p < α, so reject the null. (It doesn't prove anything, though.)" },
  { id: "s7", topic: "stats", label: "Probability", q: "Roll two dice. Chance the sum is 7?",
    options: ["1/12", "1/6", "7/36", "1/7"], answer: 1,
    explain: "6 of the 36 combos make 7: (1,6) (2,5) (3,4) (4,3) (5,2) (6,1)." },
  { id: "s8", topic: "stats", label: "Stats", q: "What is the mode of 2, 3, 3, 5, 7, 7, 7?",
    options: ["3", "5", "7", "4.9"], answer: 2,
    explain: "The mode is the most common value. 7 shows up three times." },
  { id: "s9", topic: "stats", label: "Stats", q: "Standard deviation of 5, 5, 5, 5?",
    options: ["0", "1", "5", "1.25"], answer: 0,
    explain: "No value is away from the mean, so there's no spread." },
  { id: "s10", topic: "stats", label: "Hypothesis tests", q: "A Type I error is…",
    options: ["A false positive", "A false negative", "A typo in the data", "Using the wrong test"], answer: 0,
    explain: "Rejecting a null hypothesis that was actually true." },
  { id: "s11", topic: "stats", label: "Stats", q: "Multiply every value in a dataset by 2. The variance…",
    options: ["Stays the same", "Doubles", "Becomes 4 times bigger", "Halves"], answer: 2,
    explain: "Variance uses squared distances, so it scales by 2² = 4." },
  { id: "s12", topic: "stats", label: "Sampling", q: "As the sample size grows, the standard error…",
    options: ["Grows", "Shrinks", "Stays the same", "Becomes the mean"], answer: 1,
    explain: "Standard error = σ / √n." },
  { id: "s13", topic: "stats", label: "Stats", q: "In a right-skewed distribution (like incomes), usually…",
    options: ["Mean > median", "Mean < median", "Mean = median", "There is no median"], answer: 0,
    explain: "The long right tail drags the mean up." },
  { id: "s14", topic: "stats", label: "Probability", q: "Roll a die twice. Chance of at least one six?",
    options: ["1/3", "11/36", "1/6", "2/6"], answer: 1,
    explain: "1 − P(no six twice) = 1 − 25/36 = 11/36." },
  { id: "s15", topic: "stats", label: "Bayes", q: "1% of people have a disease. A test catches 99% of cases and gives 1% false positives. You test positive. Chance you have it?",
    options: ["99%", "90%", "50%", "1%"], answer: 2,
    explain: "Per 10,000 people: 99 true positives and 99 false positives. 99 / 198 = 50%." },
  { id: "s16", topic: "stats", label: "Stats", q: "The interquartile range (IQR) is…",
    options: ["Max − min", "Q3 − Q1", "Mean − median", "Q2 − Q1"], answer: 1,
    explain: "The spread of the middle 50% of the data." },
  { id: "s17", topic: "stats", label: "Charts", q: "Best chart for the distribution of one numeric variable?",
    options: ["Pie chart", "Histogram", "Line chart", "Scatter plot"], answer: 1,
    explain: "A histogram shows where the values bunch up." },
  { id: "s18", topic: "stats", label: "Stats", q: "A trend shows up in every group but reverses when the groups are combined. This is…",
    options: ["Simpson's paradox", "Regression to the mean", "Overfitting", "The central limit theorem"], answer: 0,
    explain: "It usually happens when the group sizes are very different." },
  { id: "s19", topic: "stats", label: "Probability", q: "Expected value of one roll of a fair die?",
    options: ["3", "3.5", "4", "6"], answer: 1,
    explain: "(1 + 2 + 3 + 4 + 5 + 6) / 6 = 3.5." },
  { id: "s20", topic: "stats", label: "Bias", q: "Studying only the planes that came back to decide where to add armour is…",
    options: ["Survivorship bias", "Confirmation bias", "Selection of the fittest", "Good science"], answer: 0,
    explain: "The planes hit in the other places never came back." },
  { id: "s21", topic: "stats", label: "Probability", q: "A and B can't both happen. P(A) = 0.3, P(B) = 0.4. P(A or B)?",
    options: ["0.12", "0.7", "0.58", "0.1"], answer: 1,
    explain: "For mutually exclusive events, just add: 0.3 + 0.4." },
  { id: "s22", topic: "stats", label: "Probability", q: "A and B are independent. P(A) = 0.5, P(B) = 0.2. P(A and B)?",
    options: ["0.7", "0.1", "0.3", "0.25"], answer: 1,
    explain: "For independent events, multiply: 0.5 × 0.2." },
  { id: "s23", topic: "stats", label: "Probability", q: "A fair coin lands heads 5 times in a row. Chance the next flip is heads?",
    options: ["1/2", "1/32", "1/64", "Less than 1/2, tails is due"], answer: 0,
    explain: "Coins have no memory. Thinking tails is \"due\" is the gambler's fallacy." },
  { id: "s24", topic: "stats", label: "Stats", q: "A score of 130 when the mean is 100 and the standard deviation is 15. Its z-score?",
    options: ["1", "1.5", "2", "30"], answer: 2,
    explain: "(130 − 100) / 15 = 2." }
];

// ---------- generators: fresh numbers every time ----------
const djInt = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const djPick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const djInts = (rnd, n, lo, hi) => Array.from({ length: n }, () => djInt(rnd, lo, hi));

const DJ_GENERATORS = [
  { id: "g-mean", topic: "stats", make(rnd) {
    const xs = djInts(rnd, 5, 1, 20);
    const sum = xs.reduce((a, b) => a + b, 0);
    xs[4] += (5 - (sum % 5)) % 5; // keep the mean a whole number
    const mean = xs.reduce((a, b) => a + b, 0) / 5;
    return { label: "Stats", q: `What is the mean of ${xs.join(", ")}?`, answer: mean,
      explain: `Add them up (${mean * 5}) and divide by 5.` };
  } },
  { id: "g-median", topic: "stats", make(rnd) {
    const xs = djInts(rnd, 7, 1, 50);
    const median = [...xs].sort((a, b) => a - b)[3];
    return { label: "Stats", q: `What is the median of ${xs.join(", ")}?`, answer: median,
      explain: `Sorted: ${[...xs].sort((a, b) => a - b).join(", ")}. The 4th value is the middle.` };
  } },
  { id: "g-range", topic: "stats", make(rnd) {
    const xs = djInts(rnd, 6, 1, 99);
    const range = Math.max(...xs) - Math.min(...xs);
    return { label: "Stats", q: `What is the range of ${xs.join(", ")}?`, answer: range,
      explain: `Largest minus smallest: ${Math.max(...xs)} − ${Math.min(...xs)}.` };
  } },
  { id: "g-pct", topic: "stats", make(rnd) {
    const from = djPick(rnd, [20, 40, 80, 200, 400]); // multiples of 20 keep the answer whole
    const pct = djPick(rnd, [-50, -25, -20, -10, 10, 20, 25, 50, 75, 100]);
    const to = from + (from * pct) / 100;
    return { label: "Stats", q: `Followers went from ${from} to ${to}. What is the percent change? (Use a minus sign for a drop.)`,
      answer: pct, explain: `(${to} − ${from}) / ${from} × 100 = ${pct}%.` };
  } },
  { id: "g-ev", topic: "stats", make(rnd) {
    const prize = djPick(rnd, [60, 120, 180, 300, 600]);
    return { label: "Probability", q: `A game pays ₹${prize} if you roll a 6 on a fair die, and nothing otherwise. Expected payout in ₹?`,
      answer: prize / 6, explain: `₹${prize} × 1/6 = ₹${prize / 6}.` };
  } },
  { id: "g-z", topic: "stats", make(rnd) {
    const mean = djPick(rnd, [50, 60, 100, 500]);
    const sd = djPick(rnd, [5, 10, 15, 20, 25]);
    const z = djPick(rnd, [-2, -1, 1, 2, 3]);
    const x = mean + z * sd;
    return { label: "Stats", q: `Mean ${mean}, standard deviation ${sd}. What is the z-score of ${x}?`, answer: z,
      explain: `(${x} − ${mean}) / ${sd} = ${z}.` };
  } },
  { id: "g-binary", topic: "coding", make(rnd) {
    const n = djInt(rnd, 9, 127);
    return { label: "Binary", q: `What is binary ${n.toString(2)} in decimal?`, answer: n,
      explain: `${n.toString(2)}₂ = ${n}.` };
  } },
  { id: "g-rangesum", topic: "coding", make(rnd) {
    const a = djInt(rnd, 1, 5);
    const b = a + djInt(rnd, 3, 7);
    let total = 0;
    for (let i = a; i < b; i++) total += i;
    return { label: "Python", q: "What does this print?",
      code: `total = 0\nfor i in range(${a}, ${b}):\n    total += i\nprint(total)`, answer: total,
      explain: `range(${a}, ${b}) stops before ${b}: ${Array.from({ length: b - a }, (_, k) => a + k).join(" + ")} = ${total}.` };
  } },
  { id: "g-loop", topic: "coding", make(rnd) {
    const n = djInt(rnd, 10, 40);
    const k = djInt(rnd, 2, 7);
    return { label: "JavaScript", q: "What does this print?",
      code: `let count = 0;\nfor (let i = 0; i < ${n}; i += ${k}) count++;\nconsole.log(count);`,
      answer: Math.ceil(n / k), explain: `i takes the values 0, ${k}, ${2 * k}, … below ${n}: that's ${Math.ceil(n / k)} values.` };
  } },
  { id: "g-filter", topic: "coding", make(rnd) {
    const xs = djInts(rnd, 6, 1, 30);
    const evens = xs.filter((n) => n % 2 === 0);
    return { label: "JavaScript", q: "What does this print?",
      code: `console.log([${xs.join(", ")}].filter(n => n % 2 === 0).length)`, answer: evens.length,
      explain: evens.length ? `The even numbers are ${evens.join(", ")}.` : "There are no even numbers." };
  } },
  { id: "g-divmod", topic: "coding", make(rnd) {
    const a = djInt(rnd, 20, 99);
    const b = djInt(rnd, 3, 9);
    const ans = Math.floor(a / b) + (a % b);
    return { label: "Python", q: "What does this print?", code: `print(${a} // ${b} + ${a} % ${b})`, answer: ans,
      explain: `${a} // ${b} = ${Math.floor(a / b)} and ${a} % ${b} = ${a % b}.` };
  } }
];

const DJ_GENERATOR_SHARE = 0.4; // 40% of questions are freshly generated

function djShuffleOptions(q, rnd) {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

// Pick a question for the enabled topics, avoiding recently seen ones.
function djPickQuestion(topics, recentIds = [], rnd = Math.random) {
  const on = (t) => topics[t] !== false;
  const gens = DJ_GENERATORS.filter((g) => on(g.topic));
  let bank = DJ_BANK.filter((q) => on(q.topic));
  const unseen = bank.filter((q) => !recentIds.includes(q.id));
  if (unseen.length) bank = unseen;

  if (gens.length && (rnd() < DJ_GENERATOR_SHARE || !bank.length)) {
    const g = djPick(rnd, gens);
    return { id: g.id, topic: g.topic, type: "number", ...g.make(rnd) };
  }
  if (!bank.length) return null; // every topic switched off
  return { type: "choice", ...djShuffleOptions(djPick(rnd, bank), rnd) };
}

// "3.5", " 25 % ", "-20" all work. Returns true/false.
function djCheckAnswer(question, input) {
  if (question.type === "choice") return Number(input) === question.answer;
  const cleaned = String(input).replace(/[%₹,\s]/g, "");
  if (!/^[-+]?\d*\.?\d+$/.test(cleaned)) return false;
  return Math.abs(parseFloat(cleaned) - question.answer) < 0.01;
}

function djAnswerText(question) {
  return question.type === "choice" ? question.options[question.answer] : String(question.answer);
}

if (typeof module !== "undefined") {
  module.exports = { DJ_BANK, DJ_GENERATORS, djPickQuestion, djCheckAnswer, djAnswerText };
}

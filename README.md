# Expense and Mileage Builder

An offline, single-file web app for filling in **mileage reimbursement forms** and **expense reimbursement forms**. Open ExpenseBuilder.html in Chrome or Edge by double-clicking it. No internet connection is needed.

What it does:

- looks up miles between your saved places, and lets you type miles for places that are not in the list,
- works out totals using mileage rates that can change by date,
- adds receipts and photos (including iPhone HEIC photos) to the PDF,
- adds a signature,
- saves your work to a folder you pick, with backups,
- makes a PDF of each form, and an Excel file of the expense form.

Built as a SAW (Stand-Alone Website: one offline HTML file) with [SAW Toolkit](https://github.com/jgo-builder/saw-toolkit).

## Try it

Open ExpenseBuilder.html. It comes with a few **fictional sample places** and distances so you can see how it works.

## Set it up for your organization

1. Open the **Parameters** tab.
2. Enter your organization name. It is printed at the top of the expense form. Leave it empty for no name.
3. Replace the sample departments, places and distances with your own. You can also add places and distances on the **Employees & routes** tab.

To ship the app with your own places and distances already filled in, put your files next to the build script before building:

- src/sites.csv: columns name,address, one place per line, address in quotes.
- src/mileageLookup.json: distances, like {"Place A|Place B": 12.4}. Use the two place names in alphabetical order, joined by a vertical bar.

If those files are missing, the build uses sites.example.csv and mileageLookup.example.json (the fictional samples). Your own sites.csv and mileageLookup.json are ignored by git.

## Build from source

Needs Node.js 18 or newer.

    cd src
    npm install
    node build.js          # writes ../ExpenseBuilder.html

src/template-mileage.pdf is the blank mileage form. It is drawn by src/make_template.js.

## Tests

    cd src
    node engine.test.js                 # calculation tests
    node clickthrough.test.js           # browser test, needs Google Chrome (set CHROME if it is somewhere else)

## Your data stays on your computer

Saved forms, employee names and receipts are stored in the browser and in the folder you pick. Nothing is uploaded.

## License

Copyright (C) 2026 the Expense and Mileage Builder authors.

This project is free software, released under the GNU General Public License v3.0 or later. You may use, copy, change and share it. If you share a changed version, it must also be released under the GPL with its source. See [LICENSE](LICENSE) for the full terms.

Maintained by the Expense and Mileage Builder authors.

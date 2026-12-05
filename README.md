# PDF Decks (Poison Dart Frog Decks)
![Website Icon](images/poisonDart.png)
[My Notes](notes.md)

An online MTG deckbuilder/tester. Allows you to view cards, create a deck, and do simple goldfishing with the deck (depending on complexity). Multiplayer would allow both sides to do the same testing together or at least view decks of friends

> [!NOTE]
> This is a template for your startup application. You must modify this `README.md` file for each phase of your development. You only need to fill in the section for each deliverable when that deliverable is submitted in Canvas. Without completing the section for a deliverable, the TA will not know what to look for when grading your submission. Feel free to add additional information to each deliverable description, but make sure you at least have the list of rubric items and a description of what you did for each item.

> [!NOTE]
> Markdown Reference [documentation](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax)

### Elevator pitch

PDF Decks is a quick and easy website to build, share, and playtest MTG decks with friends. You have access to every card from MTG in one place allowing you to easily find new cards, test them, and edit your deck to improve it. Once you're all done, you can play with friends or just share your decklist with them in a visual manner. It also allows you to save your decks in one location to reference later.

### Design

![Design Image 1](MainDeckBuilder.png)
![Design Image 2](LandingPage.png)

The "Main Deck Builder" image shows what will likely be the most common page on the site. It's where most of the actual content is. The "Landing Page" is the first page you see when you look at the website. It will likely have a little more text and visuals to describe the website, but this is a rough sketch of what else could be there.

### Key features

- Able to store deck lists for registered users
- Able to pull up visuals for each card being used (Scryfall API)
- Able to easily import and export decklists to share with other people (e.g. Copy to clipboard)
- Able to save "Friends" to view their decklists (base) or easily play a game with (If complexity and scope allows)
- Able to Goldfish (AKA Playtest) decks in a solo environment or with others (If complexity and scope allows)

### Technologies

I am going to use the required technologies in the following ways.

- **HTML** - Home page with links to personal and public decks. Page to view your own decks and edit the cards inside of them. Once inside a deck, links to playtesting
- **CSS** - Small animations for hovering over cards. Visualing showing the whole deck list laid out as well as the animations for pulling up the card.
- **React** - Animations when hovering over cards or playing them when goldfishing. Clicking on a card should tap the card. Options to interact with cards in other ways. After logging in to website, you see your personal decks
- **Service** - Retrieves stored decks and cards from database. Supports logging in and logging out. Generates a link for others to view your decklist. Uses Scryfall API to retrieve images tied to MTG cards so you have visuals
- **DB/Login** - Allows users to create decks, playtest them, and view cards, but only saves them for later if logged in. May need to store a list of all MTG card names as well.
- **WebSocket** - Connects users together to be able to "play" a game together when they have completed decklists. Also displays other decklists created by other users or friends

## 🚀 Specification Deliverable

> [!NOTE]
> Fill in this sections as the submission artifact for this deliverable. You can refer to this [example](https://github.com/webprogramming260/startup-example/blob/main/README.md) for inspiration.

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Git commit requirement)
- [x] Proper use of Markdown
- [x] A concise and compelling elevator pitch
- [x] Description of key features
- [x] Description of how you will use each technology including your 3rd party API and use of WebSocket
- [x] One or more rough sketches of your application. Images must be embedded in this file using Markdown image references.

## 🚀 AWS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] **Rented EC2 server** - Followed all directions and leased the server.
- [x] **Leased domain name** - Leased the domain name for my website.
- [x] **Server accessible** from my domain: [https://pdfdecks.click](https://pdfdecks.click) - The server work using the DNS name as well as the IP address

## 🚀 HTML deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **HTML pages** - Created 4 pages to include the home page and the pages to view and create decks
- [x] **Proper HTML element usage** - Ensured code was structured with correct header and body structure
- [x] **Links** - Made sure each HTML file was able to reach the other files. Navigation on the website is easy.
- [x] **Text** - Used some filler text to represent what will inevitably be put into function. Displays information about used technologies as well
- [x] **3rd party API placeholder** - Showed images that would be obtained using the API call. Text written to show where and how it's used
- [x] **Images** - Used images to help identify how the website would be used. Worked in tandem with API for card images.
- [x] **Login placeholder** - Implemented a placeholder at the top of the pages where a user can log in to the website in order to fully utilize the DB.
- [x] **DB data placeholder** - Various textual areas that represent information that would be stored in the database if a user chooses to login and save that data.
- [x] **WebSocket placeholder** - Small textual elements used to show websocket related information such as active users (particularly friends)

## 🚀 CSS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Visually appealing colors and layout. No overflowing elements.** - I completed this section with a teal colorscheme and an easily usable sidebar.
- [x] **Use of a CSS framework** - I completed this section by use my site.css file
- [x] **All visual elements styled using CSS** - I completed this section within the site.css file
- [x] **Responsive to window resizing using flexbox and/or grid display** - All pages shift with the resizing of the window. Additionally, the builder page shifts if you choose to condense the sidebar
- [x] **Use of a imported font** - Not everything has been converted into the imported font, but a lot of the important text has been.
- [x] **Use of different types of selectors including element, class, ID, and pseudo selectors** - I ensured that the css files use all of these elements.

## 🚀 React part 1: Routing deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Bundled using Vite** - I set up Vite and bundled the files in the same way as the Simon CSS version with subfolders and jsx.
- [x] **Components** - I ported all of the html and css files using stubs to the new jsx files using react in order to correctly utilize react components instead of actually changing urls.
- [x] **Router** - I set this up properly

## 🚀 React part 2: Reactivity deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **All functionality implemented or mocked out** - I stubbed out anything that would need to be implemented fully in the future (such as authentication checking for logging in), however, everything else should functionally work. I made sure that decks could actually add and remove cards (instead of just having placeholder images) and I also made sure that you could "save" those decks (pseudo-stubbed before database implementation). I may add some small things in the future for ease of use or navigation, but the core functionality of the website is working now!
- [x] **Hooks** - I did complete this part of the deliverable.

## 🚀 Service deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] **Node.js/Express HTTP service** - Added the Express service, listening on port 4000 by default.
- [x] **Static middleware for frontend** - Express serves the frontend from the `public` directory.
- [x] **Calls to third party endpoints** - The Express service proxies Scryfall card search, card details, and card image requests.
- [x] **Backend service endpoints** - Added authentication, Scryfall proxy, friends, validation, statistics, and protected in-memory deck endpoints.
- [x] **Frontend calls service endpoints** - The frontend uses `/api` for authentication, friends, Scryfall card data, deck validation, and deck saving.
- [x] **Supports registration, login, logout, and restricted endpoint** - Auth tokens are required for session and deck API requests.
- [x] **Uses BCrypt to hash passwords** - User passwords are hashed with `bcryptjs` before being stored.

## 🚀 DB deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Stores data in MongoDB** - All decklists, including public and private, are stored in my database. Additionally, outgoing and incoming friend requests are stored in the database, alongside active friends
- [x] **Stores credentials in MongoDB** - All usernames and hashed passwords are stored in my database

## 🚀 WebSocket deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [ ] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Backend listens for WebSocket connection** - The service accepts authenticated WebSocket connections at `/ws`.
- [x] **Frontend makes WebSocket connection** - Logged-in clients connect through the Vite proxy and reconnect when the connection drops.
- [x] **Data sent over WebSocket connection** - The service sends each user the live online status of only their friends. Friends can also share decks with each other and edit them together. Decks are only updated when manually saved
- [x] **WebSocket data displayed** - The friends list shows each friend's current online/offline state and the live connection state. Also updates/shows shared decks in "My Decks" section
- [x] **Application is fully functional** - Presence updates when friends connect, disconnect, log out, or become friends. Deck creation works as expected alongside sharing and editing. Public and private decks are fully functional and authentication is fully functional

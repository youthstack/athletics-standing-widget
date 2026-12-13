(function () {
    "use strict";

    const requiredHeaders = ["team", "conference", "overall record", "conference record"];
    const script = document.currentScript;

    function addStylesheet() {
        const href = new URL("basketball-standings.css", script.src).href;
        const existing = Array.from(document.querySelectorAll("link[rel='stylesheet']"))
            .some(link => link.href === href);

        if (!existing) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            document.head.appendChild(link);
        }
    }

    function createWidget(root) {
        root.classList.add("basketball-standings");
        root.innerHTML =
            '<div class="league-buttons" role="group" aria-label="Select basketball league"></div>' +
            '<h2 class="league-title">Basketball Standings</h2>' +
            '<div class="standings-container"></div>' +
            '<div class="status" aria-live="polite"></div>';
    }

    function normalizePublishedUrl(value) {
        let url;
        try {
            url = new URL(value);
        } catch (error) {
            throw new Error("Enter a valid published Google Sheets URL.");
        }

        if (url.hostname !== "docs.google.com" ||
            !/^\/spreadsheets\/d\/(?:e\/)?[^/]+\/pub(?:html)?$/.test(url.pathname)) {
            throw new Error("Use the published spreadsheet URL ending in /pub or /pubhtml.");
        }

        url.pathname = url.pathname.replace(/\/pubhtml$/, "/pub");
        url.search = "";
        url.hash = "";
        return url;
    }

    function metadataUrlFor(baseUrl) {
        const url = new URL(baseUrl.href);
        url.pathname = url.pathname.replace(/\/pub$/, "/pubhtml");
        url.searchParams.set("widget", "true");
        url.searchParams.set("headers", "false");
        url.searchParams.set("_", String(Date.now()));
        return url;
    }

    function discoverTabsFromHtml(html, pageUrl, baseUrl) {
        const page = new DOMParser().parseFromString(html, "text/html");
        const tabs = [];
        const seenGids = new Set();
        const expectedTabPath = baseUrl.pathname.replace(/\/pub$/, "/pubhtml/sheet");
        const itemPattern = /items\.push\(\s*\{([\s\S]*?)\}\s*\)/g;

        function parseStringLiteral(value) {
            return value.slice(1, -1).replace(
                /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|\r?\n|[\s\S])/g,
                (match, escaped) => {
                    if (escaped.charAt(0) === "x" || escaped.charAt(0) === "u") {
                        return String.fromCharCode(parseInt(escaped.slice(1), 16));
                    }

                    if (escaped === "\r" || escaped === "\n" || escaped === "\r\n") {
                        return "";
                    }

                    const escapes = {
                        b: "\b",
                        f: "\f",
                        n: "\n",
                        r: "\r",
                        t: "\t"
                    };
                    return Object.prototype.hasOwnProperty.call(escapes, escaped)
                        ? escapes[escaped]
                        : escaped;
                }
            );
        }

        page.querySelectorAll("script").forEach(scriptElement => {
            let match;
            itemPattern.lastIndex = 0;
            while ((match = itemPattern.exec(scriptElement.textContent)) !== null) {
                const item = match[1];
                const nameMatch = item.match(/\bname\s*:\s*("(?:\\.|[^"\\])*")/);
                const pageUrlMatch = item.match(/\bpageUrl\s*:\s*("(?:\\.|[^"\\])*")/);
                const gidMatch = item.match(/\bgid\s*:\s*("(?:\\.|[^"\\])*"|\d+)/);

                if (!nameMatch || !pageUrlMatch || !gidMatch) {
                    continue;
                }

                const name = parseStringLiteral(nameMatch[1]);
                const tabUrlValue = parseStringLiteral(pageUrlMatch[1]);
                const gid = gidMatch[1].charAt(0) === '"'
                    ? parseStringLiteral(gidMatch[1])
                    : gidMatch[1];

                if (!name || !/^\d+$/.test(gid) || seenGids.has(gid)) {
                    continue;
                }

                let tabUrl;
                try {
                    tabUrl = new URL(tabUrlValue, pageUrl);
                } catch (error) {
                    continue;
                }

                if (tabUrl.origin !== baseUrl.origin ||
                    tabUrl.pathname !== expectedTabPath ||
                    tabUrl.searchParams.get("gid") !== gid) {
                    continue;
                }

                seenGids.add(gid);
                tabs.push({ name, gid });
            }
        });

        return tabs;
    }

    async function readText(url, description) {
        let response;
        try {
            response = await fetch(url.href, { cache: "no-store" });
        } catch (error) {
            throw new Error(
                "Could not read " + description +
                ". Confirm the spreadsheet is published and browser access is allowed."
            );
        }

        if (!response.ok) {
            throw new Error(description + " returned " + response.status + ".");
        }

        return response.text();
    }

    async function discoverTabs(baseUrl) {
        const pageUrl = metadataUrlFor(baseUrl);
        console.log(pageUrl);
        const html = await readText(pageUrl, "the published spreadsheet page");
        console.log(html)
        const tabs = discoverTabsFromHtml(html, pageUrl, baseUrl);
        if (!tabs.length) {
            throw new Error(
                "No sheet tabs were found in the published page. Publish the entire spreadsheet with its tabs visible."
            );
        }

        return tabs;
    }

    function parseCSV(text) {
        const rows = [];
        let row = [];
        let cell = "";
        let quoted = false;

        text = text.replace(/^\uFEFF/, "");

        for (let i = 0; i < text.length; i++) {
            const char = text[i];

            if (char === '"') {
                if (quoted && text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else {
                    quoted = !quoted;
                }
            } else if (char === "," && !quoted) {
                row.push(cell.trim());
                cell = "";
            } else if ((char === "\n" || char === "\r") && !quoted) {
                if (char === "\r" && text[i + 1] === "\n") {
                    i++;
                }
                row.push(cell.trim());
                if (row.some(value => value !== "")) {
                    rows.push(row);
                }
                row = [];
                cell = "";
            } else {
                cell += char;
            }
        }

        row.push(cell.trim());
        if (row.some(value => value !== "")) {
            rows.push(row);
        }
        return rows;
    }

    function parseRecord(value) {
        const match = String(value || "")
            .trim()
            .match(/^(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?$/);

        if (!match) {
            return null;
        }

        return {
            wins: Number(match[1]),
            losses: Number(match[2]),
            ties: Number(match[3] || 0)
        };
    }

    function winPct(record) {
        const games = record.wins + record.losses + record.ties;
        return games === 0 ? 0 : (record.wins + 0.5 * record.ties) / games;
    }

    function hasConferences(teams) {
        return teams.length > 0 && teams.every(team => team.group !== "");
    }

    function sortTeams(teams, useConference) {
        return teams.slice().sort((a, b) => {
            const overallA = parseRecord(a.overall);
            const overallB = parseRecord(b.overall);

            if (useConference) {
                const conferenceA = parseRecord(a.conference);
                const conferenceB = parseRecord(b.conference);
                const difference =
                    winPct(conferenceB) - winPct(conferenceA) ||
                    conferenceB.wins - conferenceA.wins;

                if (difference) {
                    return difference;
                }
            }

            return winPct(overallB) - winPct(overallA) ||
                overallB.wins - overallA.wins ||
                a.team.localeCompare(b.team);
        });
    }

    function extractTeams(csvText) {
        const rows = parseCSV(csvText);
        const headerIndex = rows.findIndex(row => {
            const headers = row.map(value => value.trim().toLowerCase());
            return requiredHeaders.every(name => headers.includes(name));
        });

        if (headerIndex === -1) {
            return null;
        }

        const headers = rows[headerIndex].map(value => value.trim().toLowerCase());
        const teams = rows.slice(headerIndex + 1).map(row => {
            const get = name => (row[headers.indexOf(name)] || "").trim();
            return {
                team: get("team"),
                group: get("conference"),
                overall: get("overall record"),
                conference: get("conference record")
            };
        }).filter(team => team.team);

        const useConference = hasConferences(teams);
        teams.forEach(team => {
            if (!parseRecord(team.overall) ||
                (useConference && !parseRecord(team.conference))) {
                throw new Error("Invalid record for team: " + team.team);
            }
        });

        return teams;
    }

    async function fetchTab(baseUrl, tab) {
        const url = new URL(baseUrl.href);
        url.searchParams.set("gid", tab.gid);
        url.searchParams.set("single", "true");
        url.searchParams.set("output", "csv");
        url.searchParams.set("t", String(Date.now()));

        const csv = await readText(url, tab.name + " CSV");
        return extractTeams(csv);
    }

    function createCell(row, value, isHeader) {
        const cell = document.createElement(isHeader ? "th" : "td");
        cell.textContent = value;
        row.appendChild(cell);
        return cell;
    }

    function initialize(root, spreadsheetUrl) {
        createWidget(root);

        const buttonsContainer = root.querySelector(".league-buttons");
        const title = root.querySelector(".league-title");
        const container = root.querySelector(".standings-container");
        const status = root.querySelector(".status");
        let baseUrl;
        try {
            baseUrl = normalizePublishedUrl(spreadsheetUrl);
        } catch (error) {
            status.textContent = error.message;
            return;
        }

        let leagueNames = [];
        let standings = Object.create(null);
        let selectedLeague = "";
        let seasonStarted = false;
        let hasLoaded = false;

        function renderTable(teams, useConference, notice) {
            const table = document.createElement("table");
            const header = document.createElement("tr");
            createCell(header, "Team", true);
            if (useConference) {
                createCell(header, "Conference Record", true);
            }
            createCell(header, "Overall Record", true);
            table.appendChild(header);

            if (notice || !teams.length) {
                const row = document.createElement("tr");
                row.className = "notice-row";
                const cell = createCell(
                    row,
                    notice || "No teams available for this league.",
                    false
                );
                cell.colSpan = useConference ? 3 : 2;
                table.appendChild(row);
            } else {
                sortTeams(teams, useConference).forEach(team => {
                    const row = document.createElement("tr");
                    row.className = "standings-row";
                    createCell(row, team.team, false);
                    if (useConference) {
                        createCell(row, team.conference, false);
                    }
                    createCell(row, team.overall, false);
                    table.appendChild(row);
                });
            }
            container.appendChild(table);
        }

        function render() {
            title.textContent = selectedLeague + " League Standings";
            container.replaceChildren();
            const teams = standings[selectedLeague];
            const useConference = hasConferences(teams);

            if (!seasonStarted) {
                renderTable(
                    [],
                    useConference,
                    "Rankings will be updated at the start of the season."
                );
                return;
            }

            if (!useConference) {
                renderTable(teams, false, "");
                return;
            }

            const groups = new Map();
            teams.forEach(team => {
                const key = team.group.toLowerCase();
                if (!groups.has(key)) {
                    groups.set(key, { name: team.group, teams: [] });
                }
                groups.get(key).teams.push(team);
            });

            Array.from(groups.values())
                .sort((a, b) => a.name.localeCompare(b.name))
                .forEach(group => {
                    const heading = document.createElement("h3");
                    heading.className = "conference-title";
                    heading.textContent = /\bconference$/i.test(group.name)
                        ? group.name
                        : group.name + " Conference";
                    container.appendChild(heading);
                    renderTable(group.teams, true, "");
                });
        }

        function setSelectedLeague(league) {
            selectedLeague = league;
            Array.from(buttonsContainer.querySelectorAll("button")).forEach(button => {
                const active = button.dataset.league === selectedLeague;
                button.classList.toggle("active", active);
                button.setAttribute("aria-pressed", String(active));
            });

            if (hasLoaded) {
                render();
            } else {
                title.textContent = selectedLeague + " League Standings";
            }
        }

        function createLeagueButtons() {
            leagueNames.forEach((league, index) => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "league-button";
                button.dataset.league = league;
                button.textContent = league;
                button.setAttribute("aria-pressed", String(league === selectedLeague));
                button.classList.toggle("active", league === selectedLeague);
                button.addEventListener("click", () => setSelectedLeague(league));
                buttonsContainer.appendChild(button);
            });
        }

        async function loadStandings() {
            if (!hasLoaded) {
                status.textContent = "Loading standings...";
            }

            try {
                const tabs = await discoverTabs(baseUrl);
                const results = await Promise.all(
                    tabs.map(async tab => ({
                        name: tab.name,
                        teams: await fetchTab(baseUrl, tab)
                    }))
                );
                const validTabs = results.filter(result => result.teams !== null);

                if (!validTabs.length) {
                    throw new Error(
                        "No tabs with the required standings headers were found."
                    );
                }

                const updatedStandings = Object.create(null);
                validTabs.forEach(tab => {
                    updatedStandings[tab.name] = tab.teams;
                });
                const updatedLeagueNames = validTabs.map(tab => tab.name);
                const updatedSeasonStarted = updatedLeagueNames.some(league => {
                    const teams = updatedStandings[league];
                    const useConference = hasConferences(teams);
                    return teams.some(team => {
                        const overall = parseRecord(team.overall);
                        const conference = useConference
                            ? parseRecord(team.conference)
                            : null;
                        return overall.wins + overall.losses + overall.ties > 0 ||
                            (conference !== null &&
                                conference.wins + conference.losses + conference.ties > 0);
                    });
                });

                const leaguesChanged =
                    updatedLeagueNames.join("\n") !== leagueNames.join("\n");
                standings = updatedStandings;
                seasonStarted = updatedSeasonStarted;

                if (leaguesChanged) {
                    if (!updatedLeagueNames.includes(selectedLeague)) {
                        selectedLeague = updatedLeagueNames[0];
                    }
                    leagueNames = updatedLeagueNames;
                    buttonsContainer.replaceChildren();
                    createLeagueButtons();
                }

                hasLoaded = true;
                status.textContent = "";
                render();
            } catch (error) {
                console.error("Basketball Standings Error:", error);
                status.textContent =
                    "Unable to update standings. " +
                    (error && error.message ? error.message : "Please try again later.");
                if (!hasLoaded) {
                    container.replaceChildren();
                }
            }
        }

        loadStandings();
        window.setInterval(loadStandings, 5 * 60 * 1000);
    }

    if (!script) {
        return;
    }

    addStylesheet();

    if (script.dataset.sheetUrl) {
        const root = document.createElement("div");
        script.parentNode.insertBefore(root, script);
        initialize(root, script.dataset.sheetUrl);
        return;
    }

    const roots = Array.from(document.querySelectorAll("[data-basketball-standings]"));
    const spreadsheetUrl = new URLSearchParams(window.location.search).get("sheet");
    roots.forEach(root => {
        if (!spreadsheetUrl) {
            createWidget(root);
            root.querySelector(".status").textContent =
                "Add a published spreadsheet URL using the ?sheet= parameter.";
            return;
        }
        initialize(root, spreadsheetUrl);
    });
})();

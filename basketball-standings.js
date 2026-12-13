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

    function normalizeSpreadsheetUrl(value) {
        let url;
        try {
            url = new URL(value);
        } catch (error) {
            throw new Error("Enter a valid published Google Sheets URL.");
        }

        if (url.hostname !== "docs.google.com") {
            throw new Error("Use a published Google Sheets URL.");
        }

        if (!/^\/spreadsheets\/d\/(?:e\/)?[^/]+\/pub$/.test(url.pathname)) {
            throw new Error("Use the spreadsheet's published-to-web URL ending in /pub.");
        }

        return url;
    }

    function normalizeLeagues(value) {
        let leagues;
        try {
            leagues = typeof value === "string" ? JSON.parse(value) : value;
        } catch (error) {
            throw new Error("League configuration must be valid JSON.");
        }

        if (!leagues || typeof leagues !== "object" || Array.isArray(leagues)) {
            throw new Error("Provide league names and GIDs as a JSON object.");
        }

        const entries = Object.entries(leagues).map(([name, gid]) => ({
            name: name.trim(),
            gid: String(gid).trim()
        }));

        if (!entries.length || entries.some(league =>
            !league.name || !/^\d+$/.test(league.gid)
        )) {
            throw new Error("Each league needs a name and a numeric GID.");
        }

        return entries;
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
            const headers = row.map(value => String(value).trim().toLowerCase());
            return requiredHeaders.every(name => headers.includes(name));
        });

        if (headerIndex === -1) {
            return null;
        }

        const headers = rows[headerIndex].map(value => String(value).trim().toLowerCase());
        const teams = rows.slice(headerIndex + 1).map(row => {
            const get = name => {
                const value = row[headers.indexOf(name)];
                return value === undefined || value === null ? "" : String(value).trim();
            };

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

    async function fetchLeague(baseUrl, league) {
        const url = new URL(baseUrl.href);
        url.searchParams.set("gid", league.gid);
        url.searchParams.set("single", "true");
        url.searchParams.set("output", "csv");
        url.searchParams.set("t", String(Date.now()));

        const response = await fetch(url.href, { cache: "no-store" });
        if (!response.ok) {
            throw new Error(
                league.name + " CSV returned " + response.status + "."
            );
        }

        const teams = extractTeams(await response.text());
        if (teams === null) {
            throw new Error(
                "Required standings headers were not found on the " +
                league.name + " tab."
            );
        }
        return teams;
    }

    function createCell(row, value, isHeader) {
        const cell = document.createElement(isHeader ? "th" : "td");
        cell.textContent = value;
        row.appendChild(cell);
        return cell;
    }

    function initialize(root, spreadsheetUrl, configuredLeagues) {
        createWidget(root);

        const buttonsContainer = root.querySelector(".league-buttons");
        const title = root.querySelector(".league-title");
        const container = root.querySelector(".standings-container");
        const status = root.querySelector(".status");
        let baseUrl;
        let leagues;
        try {
            baseUrl = normalizeSpreadsheetUrl(spreadsheetUrl);
            leagues = normalizeLeagues(configuredLeagues);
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
                button.setAttribute("aria-pressed", String(index === 0));
                button.classList.toggle("active", index === 0);
                button.addEventListener("click", () => setSelectedLeague(league));
                buttonsContainer.appendChild(button);
            });
            selectedLeague = leagueNames[0];
            title.textContent = selectedLeague + " League Standings";
        }

        async function loadStandings() {
            if (!hasLoaded) {
                status.textContent = "Loading standings...";
            }

            try {
                const results = await Promise.all(
                    leagues.map(league => fetchLeague(baseUrl, league))
                );
                const updatedStandings = Object.create(null);
                leagues.forEach((league, index) => {
                    updatedStandings[league.name] = results[index];
                });

                const updatedLeagueNames = leagues.map(league => league.name);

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

                const leaguesChanged = updatedLeagueNames.join("\n") !== leagueNames.join("\n");
                standings = updatedStandings;
                seasonStarted = updatedSeasonStarted;
                if (leaguesChanged) {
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
        initialize(root, script.dataset.sheetUrl, script.dataset.leagues);
        return;
    }

    const roots = Array.from(document.querySelectorAll("[data-basketball-standings]"));
    const params = new URLSearchParams(window.location.search);
    const spreadsheetUrl = params.get("sheet");
    const configuredLeagues = params.get("leagues");
    roots.forEach(root => {
        if (!spreadsheetUrl || !configuredLeagues) {
            createWidget(root);
            root.querySelector(".status").textContent =
                "Provide both ?sheet= and ?leagues= parameters.";
            return;
        }
        initialize(root, spreadsheetUrl, configuredLeagues);
    });
})();

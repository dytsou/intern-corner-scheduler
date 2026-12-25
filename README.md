<div align="center">
  <a href="https://github.com/dytsou/intern-corner-scheduler" target="_blank" rel="noopener noreferrer">
    <img
      src="public/social-preview.svg"
    />
  </a>
</div>

## Input (stdin)

- Line 1: `a b c`
- Line 2: `d` (number of same-once pairs)
- Next `d` lines: `e_i f_i`
- Next line: `x` (number of never-together pairs)
- Next `x` lines: `y_i z_i`

Interpretation:

- `a`: participants 1..a
- `b`: tables 1..b; participants 1..b are hosts, fixed at their table number each round
- `c`: number of rounds
- Same-once pairs: each pair should be seated together in exactly one round if possible
- Never-together pairs: must never be seated together

## Input (roster CSV)

To work with names, use a CSV file with one person per row. The program finds columns by header name, in any order, and ignores other columns.


| Column           | Alias  | Meaning                                                                                                |
| ---------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `name`           | `姓名`   | Required and unique                                                                                    |
| `host`           | `桌長`   | `1`, `y`, `yes`, `true`, `v`, `x` or `是` marks a host. Empty, `0`, `n`, `no`, `false` or `否` does not. |
| `same_once`      | `同桌一次` | Names this person should meet once                                                                     |
| `never_together` | `不同桌`  | Names this person must never sit with                                                                  |


- Separate several names in one cell with `;`, `；`, `、` or `,`. Put quotes around a cell that contains a comma.
- A copy from a spreadsheet, with tabs between the cells, also works.
- A plain list with one name per line and no header row also works. It marks no hosts.
- The number of tables is the number of hosts, unless you set it.
- The file must be UTF-8. In Excel, save it as "CSV UTF-8".

This example has a schedule for 3 rounds:

```csv
name,host,same_once,never_together
王小明,,陳美玲,
林雅婷,1,,
陳美玲,,張志豪,
李怡君,1,,張志豪
張志豪,,,
陳冠宇,,,
```

The schedule CSV has one row per person in the order of the roster, and the table number for each round:

```csv
name,round_1,round_2,round_3
王小明,2,1,2
林雅婷,1,1,1
```

## Output (stdout)

JSON with fields:

- `participants`, `tables`, `rounds`
- `table_sizes`: balanced per table
- `assignments`: list per round, each a list per table of participant IDs
- `satisfied_same_once_pairs`, `unsatisfied_same_once_pairs`
- `never_together_violations` (empty unless a trade-off dropped a rule)
- `objective_value`, `solver_status`
- `roster`: the ID and name of each person, only with `--roster`
- `tradeoff`, `repeated_pairs`: the rule that was bent and the pairs that meet more than once, only for a [trade-off](#trade-offs)

## Install

```bash
make install
```

## Run

### Docker development stack (web UI + separate API)

```bash
make run          # builds and starts the web UI and the separate API in Docker
                  # web UI:  http://localhost:${WEB_PORT:-5173}
                  # API:     http://localhost:${API_PORT:-8000} (not used by browser scheduling)
make run-down     # stop the Docker containers
```

### CLI

Pipe input into the program:

```bash
# example
cat <<EOF | make run-cli
6 2 3
1
3 5
1
1 4
EOF
```

Or directly:

```bash
cd python && python3 main.py < input.txt
```

Use a roster CSV and write the schedule to a CSV file:

```bash
make run-cli ARGS="--roster roster.csv --rounds 3 --output schedule.csv"
```

- `--roster FILE`: read the roster from a file, or from stdin with `-`. The files for `--roster` and `--output` must be in your home folder or the current folder.
- `--rounds N`: number of rounds, required with `--roster`
- `--tables N`: number of tables, needed when the roster marks no hosts
- `--output FILE`: write the schedule CSV. This also works without `--roster`.
- `--tradeoff {repeat,never_together}`: the rule to bend when no schedule keeps every rule

#### Trade-offs

Sometimes no schedule keeps every rule, or the solver finds none within the time limit. The program then looks for a schedule that bends one kind of rule and keeps the others. The number of rounds never changes.


| Kind             | What bends                                                |
| ---------------- | --------------------------------------------------------- |
| `repeat`         | People may meet more than once, as few times as possible. |
| `never_together` | Never-together rules may be dropped, as few as possible.  |


For example, these rules have no schedule, because 3 rounds seat every two guests together once:

```bash
printf '6 2 3\n1\n3 5\n1\n4 6\n' | make run-cli ARGS="--output schedule.csv"
```

The program lists each option with its cost on stderr. In a terminal, enter the number of the option. Otherwise, run the command again with `--tradeoff`. If you choose no option, the program does not write the file and exits with code 1.

If this second search finds a schedule that keeps every rule after all, the program uses it as a normal result.

The two options together take at most the time limit once more. A run without options does not look for trade-offs.

## Web Interface

The React + Vite frontend solves schedules in the user's browser with OR-Tools CP-SAT compiled to WebAssembly. Cloudflare Pages serves static files; it does not run the Python API or receive schedule inputs.

### Run the Frontend Locally

```bash
pnpm install --frozen-lockfile
pnpm dev
```

To build and preview the production files locally:

```bash
pnpm build
pnpm preview
```

The production output is written to `docs/`. The `public/_headers` file adds the COOP and COEP response headers needed for browser isolation.

### Use a Roster

1. Under **Participants**, choose **Paste names** and paste one name per line, or the [roster CSV](#input-roster-csv). Then select **Import roster**. To use a file, choose **Import CSV**. To type the counts, choose **Enter numbers**.
2. Set the number of rounds, then generate the schedule. The number of participants is the number of names, and the number of tables is the number of hosts when the roster marks any.
3. Select **Download CSV** in the results to save `schedule.csv`.

An import replaces the pairs and the table count in the form. Each pair member is a dropdown of the roster names: type part of a name to search it, then pick it with the arrow keys and Enter, or with the mouse. The number of participants comes from the roster, and so do the tables when it marks hosts, so neither is typed. Without hosts, type the number of tables. Clear the roster to type the count under **Enter numbers**.

When no schedule keeps every rule, the page offers the same [trade-offs](#trade-offs) as the CLI, each with its cost. Select one to open its schedule. A notice above the schedule says which rule was not kept.

### Cloudflare Pages Settings

Connect the repository to Cloudflare Pages with these build settings:


| Setting                   | Value                       |
| ------------------------- | --------------------------- |
| Build command             | `pnpm run build:cloudflare` |
| Build output directory    | `docs`                      |
| `NODE_VERSION`            | `22`                        |
| `PNPM_VERSION`            | `10.20.0`                   |
| `SKIP_DEPENDENCY_INSTALL` | `1`                         |


The build command installs locked dependencies and generates `docs/` in one step. `SKIP_DEPENDENCY_INSTALL=1` prevents Pages from running a second dependency install. Keep the Pages project static: no Pages Functions or Worker API are needed for browser scheduling.

### Python API and CLI

The Python CLI, FastAPI service, and Docker setup remain available as separate tools. Start the API locally with `make serve-backend`; its documentation is available at `http://localhost:8000/docs`. The browser frontend does not need a backend URL or API server.

## API Documentation

The FastAPI backend provides a REST API for scheduling. When the server is running, interactive API documentation is available at:

- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

### API Endpoint

**POST `/api/schedule`**

Generate a schedule based on constraints.

**Request Body:**

```json
{
  "participants": 6,
  "tables": 2,
  "rounds": 3,
  "same_once_pairs": [
    {"u": 3, "v": 5}
  ],
  "never_together_pairs": [
    {"u": 1, "v": 4}
  ],
  "time_limit_seconds": 60
}
```

**Response:**

```json
{
  "participants": 6,
  "tables": 2,
  "rounds": 3,
  "table_sizes": [3, 3],
  "table_sizes_per_round": [[3, 3], [3, 3], [3, 3]],
  "assignments": [
    [[1, 3, 5], [2, 4, 6]],
    [[1, 5, 6], [2, 3, 4]],
    [[1, 3, 6], [2, 4, 5]]
  ],
  "satisfied_same_once_pairs": [[3, 5]],
  "unsatisfied_same_once_pairs": [],
  "never_together_violations": [],
  "objective_value": 1017,
  "solver_status": "OPTIMAL"
}
```

### Health Check

**GET `/health`**

Returns the health status of the API.

**Response:**

```json
{
  "status": "healthy"
}
```

## Modeling Notes

- Hosts (1..b) are fixed to their own table every round.
- Tables are balanced: first `a % b` tables have size `a//b + 1`, others `a//b`.
- Non-hosts do not sit at the same table in consecutive rounds.
- Objective maximizes how many same-once pairs are met exactly once; never-together is enforced strictly.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
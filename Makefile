PYTHON ?= python3
PIP ?= pip3
PNPM ?= pnpm

.PHONY: install install-frontend install-backend run run-cli run-down serve serve-frontend serve-backend build deploy-preview deploy-production lint test

# Install all dependencies (Python backend + Node.js frontend)
install: install-backend install-frontend

# Install Python backend dependencies
install-backend:
	@echo "Installing Python dependencies..."
	$(PYTHON) -m venv .venv
	.venv/bin/pip install --upgrade pip
	.venv/bin/pip install -r requirements.txt

# Install Node.js frontend dependencies
install-frontend:
	@echo "Installing Node.js dependencies..."
	$(PNPM) install

# Start frontend + backend together via Docker (builds images, runs in background)
run:
	docker compose up --build -d

# Stop the Docker containers started by `make run`
run-down:
	docker compose down

# Run the Python CLI (usage: make run-cli < input.txt, or
# make run-cli ARGS="--roster roster.csv --rounds 3 --output schedule.csv")
run-cli:
	.venv/bin/python python/main.py $(ARGS)

# Run FastAPI development server (backend)
serve: serve-backend

serve-backend:
	.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Run Vite development server (frontend)
serve-frontend:
	$(PNPM) run dev

# Build React app for production
build:
	$(PNPM) run build

# Build and deploy the frontend to a Cloudflare Pages preview deployment
deploy-preview:
	$(PNPM) run deploy:preview

# Build and deploy the frontend to the Cloudflare Pages production branch
deploy-production:
	$(PNPM) run deploy:production

# Run tests
test:
	PYTHONPATH=. .venv/bin/pytest tests/ -v

# Lint Python code
lint: lint-python

lint-python:
	@echo "Linting Python code..."
	.venv/bin/flake8 app/ tests/ python/ --count --select=E9,F63,F7,F82 --show-source --statistics

# Lint frontend code (JavaScript/React)
lint-frontend:
	@echo "Linting frontend code..."
	$(PNPM) run lint

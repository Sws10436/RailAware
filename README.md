<div align="center">

# RailAware

### Anticipate Risks. Travel Smarter.

**AI-Powered Railway Journey Intelligence**

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![LightGBM](https://img.shields.io/badge/ML-LightGBM-228B22)
![DynamoDB](https://img.shields.io/badge/Database-DynamoDB%20Local-4053D6)
![Status](https://img.shields.io/badge/Status-Hackathon%20Prototype-blue)

*Predict connection risks before travelling, monitor journeys
as conditions change, and discover recovery options before
a missed connection leaves you stranded.*

</div>

---

<!-- RAILAWARE_LIVE_DEPLOYMENT_START -->

## Live Cloud Deployment

**RailAware is deployed and publicly accessible.**

| Resource | Link |
| --- | --- |
| Live application | [Open RailAware](https://railaware-pi6i.onrender.com) |
| Source repository | [GitHub - RailAware](https://github.com/Sws10436/RailAware) |
| Backend health | [API health](https://railaware-pi6i.onrender.com/api/health) |
| ML service health | [ML health](https://fog-mode-ml.onrender.com/health) |

### Try the Demo

1. Open the live application.
2. Register using a fictional US demo phone number in the reserved 202-555-0100 to 202-555-0199 range.
3. Use the simulated OTP displayed by the application.
4. Create a connecting railway journey.
5. Explore historical pre-booking connection risk.
6. Use the journey monitor and scenario simulator to explore delays, connection risk, recovery alternatives and in-app alerts.

Do not enter real phone numbers, passenger details, PNRs or location information. Demo authentication is simulated and is not suitable for production identity verification.

### Deployment Architecture

The application is hosted as a Docker-based Render web service containing the React frontend, Express backend and DynamoDB Local database.

The trained LightGBM models are hosted separately through a FastAPI ML service on Render.

- Frontend and backend are served from the same public origin.
- DynamoDB Local is restricted to the container loopback interface.
- The historical database seed contains 186,119 validated railway timetable records.
- The ML prediction service requires server-side API authentication for prediction requests.
- The cloud application operates independently of the developer's laptop.
- No paid infrastructure was requested for this demonstration.

### Deployment Verification

Verified on 20 December 2026:

- Docker image build and cloud runtime startup.
- Java 17 compatibility with the deployed DynamoDB Local version.
- Build-time and runtime database socket isolation.
- Readiness of both DynamoDB tables.
- Six of six public endpoint checks passed.
- All four ML model bundles loaded.
- Demo registration, login and dashboard access.
- Historical pre-booking risk prediction.
- Journey creation and monitoring.
- Simulated delay and critical connection risk.
- Recovery alternatives and in-app notifications.
- Journey and simulated delay persistence across browser refresh.

### Demo Limitations

- Render free instances may sleep during inactivity. Initial requests can take longer while services restart.
- DynamoDB Local uses ephemeral cloud storage. Demo records may be lost when the instance restarts or is redeployed.
- Railway timetables and historical ML data are not verified live railway information.
- Train observations, OTP delivery and the EventBridge/Lambda/SNS-style event pipeline are simulated.
- DynamoDB Local uses AWS-compatible APIs but is not a managed AWS DynamoDB deployment.
- Arrival estimates fall back to timetable-based calculations when verified station observations are unavailable.
- Historical risk estimates are advisory and do not represent guaranteed passenger outcomes.
- Current train schedules, cancellations, platforms and seat availability must be verified through official railway sources.

<!-- RAILAWARE_LIVE_DEPLOYMENT_END -->

## Table of Contents

- [Overview](#overview)
- [Problem Statement](#problem-statement)
- [Our Solution](#our-solution)
- [Key Features](#key-features)
- [Passenger Workflow](#passenger-workflow)
- [System Architecture](#system-architecture)
- [AWS Architecture and Implementation](#aws-architecture-and-implementation)
- [Machine Learning](#machine-learning)
- [Model Evaluation](#model-evaluation)
- [Datasets](#datasets)
- [Technology Stack](#technology-stack)
- [Repository Structure](#repository-structure)
- [Getting Started](#getting-started)
- [Testing and Verification](#testing-and-verification)
- [Deployment Status](#deployment-status)
- [Security and Privacy](#security-and-privacy)
- [Limitations](#limitations)
- [Future Roadmap](#future-roadmap)
- [Documentation](#documentation)
- [Acknowledgements](#acknowledgements)

---

## Overview

RailAware, originally developed under the project name
FOG MODE, is an intelligent multi-leg railway journey
decision-support application.

Traditional railway tracking applications primarily report
the status of individual trains. RailAware focuses on the
relationship between consecutive trains and the passenger's
ability to complete an interchange.

The system combines historical machine learning, journey
monitoring, connection feasibility assessment, adaptive
alerts, and alternative travel recommendations.

RailAware is a research and hackathon prototype, not an
official railway service or a production-validated passenger
safety system.

## Problem Statement

Passengers travelling through multiple railway connections
face uncertainty when their incoming train is delayed.

A delay of the same duration can have very different
consequences depending on the available transfer window,
the connecting train's departure, and the time needed to
change platforms.

Common challenges include:

- Limited visibility into connection risk before booking.
- Difficulty interpreting delays across multiple journey legs.
- Insufficient time to plan recovery after a disruption.
- Fragmented information about alternative trains.
- Uncertainty in estimated arrival times.
- Increased vulnerability during disruptions such as fog.

RailAware addresses the connection-planning problem rather
than treating every train delay as an isolated event.

The current models do not use weather or visibility inputs
and have not been independently validated for winter fog.

## Our Solution

RailAware provides three complementary layers of intelligence.

| Stage | Capability | Passenger benefit |
|---|---|---|
| Before travelling | Historical connection risk estimation | Understand the relative risk of a planned interchange |
| During travelling | Connection monitoring and feasibility assessment | Identify deteriorating transfer windows |
| During disruption | Alerts and recovery recommendations | Explore possible alternatives before making a decision |

Historical ML predictions and monitoring-time rule-based
assessments are deliberately distinguished.

The system does not claim that historical risk estimates
represent verified real-time railway conditions.

## Key Features

### 1. Multi-Leg Journey Planning

- Search railway stations and train schedules.
- Construct journeys containing multiple train legs.
- Configure interchange and transfer requirements.
- Save journeys for continued monitoring.
- View individual legs and connection details.

### 2. Pre-Booking Connection Risk Intelligence

A trained LightGBM classifier estimates historical transfer
infeasibility risk using train identifiers, interchange
station, scheduled connection gap, and historical delay
statistics.

The interface communicates:

- Calibrated historical risk probability.
- Historical observation counts.
- Model provenance and version.
- Missing-history and unseen-category cautions.
- Experimental risk threshold.
- Historical dataset limitations.

The supported historical prediction scenario uses distinct
trains, a common interchange station, and a scheduled
connection gap between 15 and 180 minutes.

### 3. Arrival Delay and Uncertainty Estimation

The ML service contains trained arrival delay regression
and quantile prediction models.

The quantile models estimate:

- P10: lower arrival delay estimate.
- P50: median arrival delay estimate.
- P90: upper arrival delay estimate.

P10 and P90 form a nominal 80% prediction interval.

Trained arrival inference requires suitable preceding
station observations and route features. When verified
inputs are unavailable, the integrated application uses
a clearly identified timetable-and-delay baseline instead
of presenting a fabricated trained-model prediction.

### 4. Connection Monitoring

The monitoring workflow evaluates the effective arrival
and departure times of consecutive journey legs.

It considers available transfer time, configured transfer
requirements, delay information, and data freshness.

The application supports connection states including:

- LOW
- MODERATE
- HIGH
- CRITICAL
- UNKNOWN

Monitoring-time connection assessment is rule-based.
Its risk scores are not calibrated ML probabilities.

### 5. Adaptive Alerts

The event-driven workflow generates alerts when relevant
journey conditions deteriorate.

Features include:

- Connection risk alerts.
- Significant delay alerts.
- In-app notification history.
- Alert preferences.
- Duplicate alert prevention.

External SMS delivery is simulated in the current demo.

### 6. Recovery Recommendations

When a connection becomes high-risk or critical, RailAware
can suggest recovery options.

Alternative recommendations are ranked using rule-based
criteria rather than a trained recommendation model.

Historical train candidates are labelled **Timetable-based**.
Mock candidates are labelled **Simulated alternative**.

Live running status, operating-day validity, boarding
feasibility and seat availability are not guaranteed.

Passengers must verify recommendations through official
railway services before booking or travelling.

### 7. Interactive Journey Demonstration

The demonstration supports controlled delay simulation
to demonstrate how a journey can transition from a
lower-risk state to a critical connection.

The demonstration uses fictional passenger accounts and
simulated railway conditions.

GPS collection and PNR entry are disabled in the public
demonstration, including password-free access mode.

## Passenger Workflow

```mermaid
flowchart TD
    A["Sign in with demo account"] --> B["Plan multi-leg journey"]
    B --> C["Review historical connection risk"]
    C --> D["Save journey"]
    D --> E["Monitor train legs"]
    E --> F["Assess transfer feasibility"]
    F --> G{"High or critical risk?"}
    G -->|No| E
    G -->|Yes| H["Generate alerts"]
    H --> I["Rank recovery options"]
    I --> J["Verify options with official railway services"]
```

## System Architecture

### Implemented Demonstration Architecture

```mermaid
flowchart TD
    U["Passenger Browser"] --> UI["React + TypeScript Frontend"]
    UI --> API["Express REST API"]

    API --> AUTH["Demo Authentication and Optional Access Gate"]
    API --> PLAN["Journey Planning and Management"]
    API --> MLCLIENT["External ML Provider"]

    PLAN --> DB[("DynamoDB Local: Application Table")]
    PLAN --> SCHED[("Historical Train Schedule Table")]

    MLCLIENT --> ML["Python FastAPI ML Service"]
    ML --> HIST["Historical Feature Retrieval"]
    ML --> CLASS["LightGBM Connection Classifier"]
    ML --> ARR["Arrival Regression and Quantile Models"]
    CLASS --> CAL["Sigmoid Probability Calibration"]

    API --> BUS["Local Event Bus"]
    BUS --> MON["Train Monitoring Handler"]
    MON --> TRAIN["Simulated Train Status Provider"]
    MON --> ASSESS["Connection Assessment Handler"]
    ASSESS --> RISK["Rule-Based Connection Assessment"]
    RISK --> ALT["Alternative Recommendation Engine"]
    ALT --> SCHED

    ASSESS --> DB
    ASSESS --> ALERT["Alert Dispatcher"]
    ALERT --> DB
    ALERT --> NOTIF["In-App Alerts and Simulated Delivery"]
```

### Architectural Principles

- Separation of frontend, backend, ML and persistence.
- Provider-based integration interfaces.
- Event-driven monitoring and alert orchestration.
- Explicit prediction provenance.
- Historical-data and simulation transparency.
- User-scoped journey access.
- Replaceable external service integrations.

The local demonstration runs the integrated application
with DynamoDB Local and an external Python ML service.

An independently deployed cloud ML service is also
available. The full-stack demonstration does not depend
on a completed AWS cloud deployment.

## AWS Architecture and Implementation

RailAware is designed around AWS-compatible persistence
and event-driven application components.

The repository includes AWS infrastructure definitions
and Lambda-style application handlers.

### AWS Target Architecture

```mermaid
flowchart TD
    U["Passenger Application"] --> API["Express API"]
    API --> DDB[("Amazon DynamoDB")]
    API --> EB["Amazon EventBridge"]

    TIMER["Scheduled EventBridge Rule"] --> MON["AWS Lambda: Train Monitor"]
    MON --> EB
    MON --> DDB

    EB --> ASSESS["AWS Lambda: Connection Assessor"]
    ASSESS --> ML["External ML Inference Service"]
    ASSESS --> DDB
    ASSESS --> EB

    EB --> ALERT["AWS Lambda: Alert Dispatcher"]
    ALERT --> SNS["Amazon SNS"]
    ALERT --> DDB

    MON --> DLQ["Amazon SQS Dead-Letter Queue"]
    ASSESS --> DLQ
    ALERT --> DLQ
```

This diagram represents the intended AWS deployment
architecture, not a claim that these managed services
are currently deployed.

### AWS Service Mapping

| AWS service | Intended responsibility | Current implementation |
|---|---|---|
| Amazon DynamoDB | Journey, prediction, notification and schedule persistence | DynamoDB Local tested |
| AWS Lambda | Monitoring, assessment and alert handlers | Handlers executed locally |
| Amazon EventBridge | Scheduled monitoring and event routing | Local event bus |
| Amazon SNS | External notification delivery | Simulated delivery |
| Amazon SQS | Dead-letter handling | Infrastructure definition; cloud execution unverified |
| AWS IAM | Service permissions and access policies | Infrastructure policy definitions |
| AWS SAM | Infrastructure deployment | Template included; cloud deployment unverified |

### DynamoDB Design

The application uses a single-table design for its
journey-related entities.

| Component | Responsibility |
|---|---|
| PK | Entity partitioning |
| SK | Entity hierarchy and ordered access |
| GSI1 | User lookup, journey status and catalog access |
| GSI2 | Direct journey and connection lookup |
| TTL | Expiration of temporary and time-limited records |

Stored entities include:

- User profiles and OTP challenges.
- Journeys, legs and connections.
- Prediction records and provenance.
- Alternative recommendations.
- Notifications and alert deduplication markers.

The demonstration uses the isolated application table
`FogModeDemo`, isolated from the development application
table `FogModeMain`.

Historical train schedules are stored separately in
`FogMode_TrainSchedules`.

The historical schedule table uses:

- Partition key: `train_number`.
- Sort key: `station_sequence`.
- Secondary index: `StationDepartureIndex`.

The station departure index supports retrieval of
candidate trains departing from an interchange station.

See the [DynamoDB design documentation](docs/architecture/DYNAMODB_DESIGN.md)
for detailed entity and access patterns.

## Machine Learning

RailAware includes five trained LightGBM models and
a probability calibration component.

| Component | Algorithm | Purpose |
|---|---|---|
| Arrival point prediction | LightGBM L1 regression | Estimate reported arrival delay |
| P10 prediction | LightGBM quantile regression | Lower delay estimate |
| P50 prediction | LightGBM quantile regression | Median delay estimate |
| P90 prediction | LightGBM quantile regression | Upper delay estimate |
| Connection risk | LightGBM binary classifier | Estimate historical transfer infeasibility |
| Calibration | Sigmoid calibration | Improve probability reliability on evaluated data |

### Arrival Delay Model

The arrival model uses 13 features describing:

- Train and station identifiers.
- Railway zone.
- Station sequence and route distances.
- Scheduled segment travel time.
- Previous station reported delay.
- Scheduled hours and calendar characteristics.

The target station's actual delay is excluded from
the input features.

The model predicts reported station arrival delay,
not GPS-based train position or speed.

### Historical Connection Risk Model

The connection classifier uses 18 features describing:

- Incoming and connecting train identifiers.
- Interchange station and railway zone.
- Scheduled connection gap.
- Historical arrival and departure delay statistics.
- Historical observation counts and availability.
- Scheduled hours and calendar characteristics.
- Overnight connection indicator.

The experimental target is defined as:

```text
Actual connection gap =
    Reported connecting-train departure
    - Reported incoming-train arrival

Transfer infeasibility proxy =
    Actual connection gap < 10 minutes
```

This target is a reconstructed timing-based proxy.
It does not represent observed passenger boarding outcomes.

Historical feature retrieval uses a cutoff 24 hours
before the scheduled interchange arrival.

Only events with timestamps strictly earlier than the
cutoff are used. Actual historical publication times
are unavailable, so complete real-world leakage prevention
has not been established.

### Probability Calibration

Sigmoid calibration was selected using validation-period
Brier score.

The experimental classification threshold is approximately
19.28%, selected using validation F1 score.

The threshold is not an official railway safety threshold.

A low predicted risk or negative risk flag does not
guarantee a successful connection.

## Model Evaluation

All results below are from held-out historical test
datasets, not live production railway evaluation.

### Arrival Delay Prediction

Test samples: **184,871**

| Metric | Persistence baseline | LightGBM |
|---|---:|---:|
| MAE | 9.9130 min | 7.4776 min |
| RMSE | 30.4839 min | 27.8077 min |
| R-squared | 0.8323 | 0.8604 |
| Within 5 minutes | 61.07% | 69.76% |
| Within 10 minutes | 75.75% | 83.83% |
| Within 15 minutes | 83.60% | 89.57% |

**MAE reduction: approximately 24.57%.**

The model underestimates reported delays by approximately
1.60 minutes on average.

### Arrival Uncertainty

| Metric | Result |
|---|---:|
| Nominal prediction interval | 80% |
| Observed test coverage | 78.54% |
| Mean interval width | 23.72 min |
| Median interval width | 13.96 min |

The trained quantile models improve individual quantile
loss over the evaluated residual baseline, but do not
outperform that baseline on both interval coverage and
mean interval width.

### Historical Connection Risk

Test samples: **277,561**

| Model | ROC-AUC | Average precision | Brier score |
|---|---:|---:|---:|
| Historical prevalence | 0.5000 | 0.0773 | 0.0713 |
| Scheduled gap baseline | 0.6973 | 0.1521 | 0.0679 |
| LightGBM uncalibrated | 0.8452 | 0.3599 | 0.0615 |
| LightGBM calibrated | 0.8452 | 0.3599 | 0.0592 |

ROC-AUC measures discrimination, not classification
accuracy.

### Classification at the Selected Threshold

| Metric | Result |
|---|---:|
| Accuracy | 88.80% |
| Precision | 34.03% |
| Recall | 47.84% |
| F1 score | 0.3977 |

The selected threshold improves recall relative to the
evaluated uncalibrated 0.5-threshold configuration, but
reduces precision and overall accuracy.

The classifier still misses more than half of positive
test cases at the selected threshold.

Unseen categorical inputs exhibit substantial risk
underestimation. The application exposes caution indicators
rather than concealing this limitation.

See the complete [ML Model Report](ml-service/MODEL_REPORT.md)
for training methodology, evaluation and limitations.

## Datasets

The project uses historical Indian railway data associated
with the RSTGCN research repository and a supplementary
historical timetable dataset.

| Data component | Count |
|---|---:|
| Historical delay observations | 1,282,325 |
| Historical trains | 3,892 |
| Historical stations | 4,736 |
| Prepared arrival samples | 1,109,583 |
| Constructed connection pairs | 1,954,278 |
| Retained connection training, validation and test samples | 1,599,548 |
| Historical arrival statistics records | 718,279 |
| Historical departure statistics records | 708,696 |
| Processed supplementary timetable records | 186,119 |

### Data Sources

- [RSTGCN Railway Research Repository](https://github.com/KoyenaChowdhury/RSTGCN/)
- Historical delay and route observations from September 2024.
- Railway station-to-zone mapping.
- Supplementary timetable file `Train_details_22122017.csv`.

The timetable is historical and must not be treated as
a current railway schedule.

Arrival and departure delay values in the supplied
historical dataset are identical and are treated as a
shared reported delay signal.

Overlapping JSON and CSV observations were not combined
to artificially increase the dataset size.

Dataset redistribution permissions remain subject to
verification. No ownership or redistribution licence
is asserted over third-party railway datasets.

### Runtime Artifacts

The required trained model bundles are:

```text
arrival_lightgbm_regressor.joblib
arrival_lightgbm_quantiles.joblib
connection_lightgbm_classifier.joblib
connection_calibration.joblib
```

The repository uses Git LFS for large model and processed
data artifacts.

Git LFS is required when cloning the complete ML runtime.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| UI and routing | Lucide React, React Router |
| Backend | Node.js, Express, TypeScript |
| Authentication | JWT, OTP provider abstraction |
| ML inference | Python, FastAPI, Uvicorn |
| Machine learning | LightGBM, scikit-learn |
| Data processing | pandas, NumPy |
| Persistence | DynamoDB Local, AWS SDK, boto3 |
| Event orchestration | Local event bus, Lambda-style handlers |
| Cloud infrastructure design | AWS SAM, DynamoDB, EventBridge, SNS, SQS, IAM |
| ML cloud hosting | Render |
| Source control | Git, GitHub, Git LFS |
| Testing | Vitest, Python integration checks |

## Repository Structure

```text
RailAware/
|
|-- frontend/
|   |-- src/
|   |-- package.json
|   `-- vite.config.ts
|
|-- backend/
|   |-- src/
|   |-- tests/
|   `-- package.json
|
|-- ml-service/
|   |-- data/
|   |-- models/
|   |-- ml_api.py
|   |-- ml_inference.py
|   |-- historical_feature_lookup.py
|   |-- model_loader.py
|   |-- requirements.txt
|   |-- test_end_to_end.py
|   `-- MODEL_REPORT.md
|
|-- infrastructure/
|   |-- dynamodb/
|   |-- eventbridge/
|   |-- iam/
|   |-- sns/
|   `-- template.yaml
|
|-- docs/
|   |-- api/
|   `-- architecture/
|
|-- .env.example
|-- package.json
`-- README.md
```

The repository retains its original FOG MODE name and
internal identifiers for compatibility. RailAware is
the current passenger-facing product identity.

## Getting Started

### Prerequisites

- Git and Git LFS.
- Node.js 22 and npm.
- Python 3.13 for the evaluated ML runtime.
- Java and DynamoDB Local for database-backed development.

The default local development configuration can be
used without paid external API credentials.

### 1. Clone the Repository

```bash
git lfs install
git clone https://github.com/Sws10436/RailAware.git
cd RailAware
git lfs pull
```

### 2. Configure the Application

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

On Linux or macOS:

```bash
cp .env.example .env
```

Review the environment template before starting the
application.

Use development-only credentials and fictional passenger
information.

Never commit private environment files or production
credentials.

### 3. Install Application Dependencies

```bash
npm run install:all
```

### 4. Start the Local Development Application

Terminal 1:

```bash
npm run dev:backend
```

Terminal 2:

```bash
npm run dev:frontend
```

For local frontend development, ensure that the frontend
API base URL points to the local backend.

Create `frontend/.env.local` with:

```dotenv
VITE_API_BASE_URL=/api
```

The development frontend is normally available at:

```text
http://localhost:5173
```

Backend health endpoint:

```text
http://localhost:4000/api/health
```

The default development configuration supports mock
providers and local-file persistence.

### 5. Start the Trained ML Service

From the repository root, using Windows PowerShell:

```powershell
Set-Location ml-service

python -m venv .venv

& .\.venv\Scripts\python.exe -m pip install `
    -r requirements.txt

& .\.venv\Scripts\python.exe -m uvicorn `
    ml_api:app --host 127.0.0.1 --port 8001
```

ML health endpoint:

```text
http://127.0.0.1:8001/health
```

To connect the local backend to the trained ML service,
update the root `.env`:

```dotenv
ML_PROVIDER_MODE=external
ML_SERVICE_URL=http://127.0.0.1:8001
ML_SERVICE_API_KEY=
```

Restart the development backend after changing its
environment configuration.

The local ML service exposes:

| Endpoint | Purpose |
|---|---|
| GET /health | Model service readiness |
| POST /prebooking-risk | Historical connection risk |
| POST /arrival-delay | Arrival delay inference |
| POST /eta | ETA inference with provenance and fallback |

Use the ML handover documentation and API schemas for
request requirements.

### 6. Optional DynamoDB Local Integration

Download DynamoDB Local from the official AWS documentation:

https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.html

Start a local instance and provision the required
application and historical schedule tables.

For database-backed development, the relevant root
environment settings include:

```dotenv
DYNAMODB_MODE=aws
DYNAMODB_ENDPOINT=http://127.0.0.1:8000
DYNAMODB_TABLE_NAME=FogModeMain
AWS_REGION=ap-south-1
HISTORICAL_CATALOG_ENABLED=true
HISTORICAL_SCHEDULE_TABLE=FogMode_TrainSchedules
```

The application table schema is provided in:

```text
infrastructure/dynamodb/table.json
```

The historical schedule CSV is provided in:

```text
ml-service/data/processed/dynamodb_train_schedules.csv
```

The historical schedule table and its secondary index
must be created and populated before historical train
catalog queries can operate.

A fully automated, independently verified fresh database
bootstrap is not included in the current submission.

Use the default local-file configuration for the
simplest initial application startup.

## Testing and Verification

### Backend Tests

```bash
npm --prefix backend test
```

### Application Build

```bash
npm run build
```

### Verified Development Scenarios

Development verification included:

- Trained ML artifact loading.
- Historical feature reconstruction.
- Calibrated connection prediction.
- Arrival inference and quantile prediction.
- DynamoDB Local persistence and retrieval.
- Password-protected and password-free demo access.
- Dedicated access middleware tests (19 passed).
- Public production endpoint checks (7 passed).
- User-scoped journey operations.
- Controlled delay simulation.
- Critical connection assessment.
- Recovery recommendation generation.
- Alert deduplication.
- Alternative presentation tests.
- Frontend TypeScript compilation and production build.
- Cloud ML authentication and health checks.
- Cloud-to-local historical prediction consistency
  for a selected test request.

These checks demonstrate prototype functionality.

They do not establish comprehensive production security,
operational railway accuracy, throughput or scalability.

## Deployment Status

| Component | Status |
|---|---|
| Full-stack source code | Published on GitHub |
| React production build | Locally validated |
| Express application | Locally validated |
| Trained ML inference | Locally validated |
| Cloud ML service | Deployed on Render |
| DynamoDB Local integration | Validated in development |
| Public full-stack demo | Password-free access verified through a temporary public tunnel |
| Managed AWS infrastructure | Defined; deployment unverified |
| Independent full-stack cloud hosting | Not completed |

### Cloud ML Service

Public health endpoint:

https://fog-mode-ml.onrender.com/health

The cloud ML prediction endpoints require a server-side
API key.

The API key is not included in the repository or frontend.

The cloud service may experience cold starts or temporary
unavailability due to free-tier hosting constraints.

The public health endpoint is not a full-stack application
or an unrestricted prediction interface.

### Demonstration Video

The hackathon demonstration video is provided through
the submission form.

### AWS Deployment

The repository contains an AWS SAM template and supporting
infrastructure definitions for a future managed deployment.

Before deploying to an AWS account, review the template,
build and package requirements, IAM permissions, data
provisioning, secrets management and potential charges.

The AWS target architecture has not been validated as a
complete deployed cloud stack.

## Security and Privacy

The demonstration incorporates:

- Optional password-based access gating, enabled by default in protected demo mode.
- Signed access cookies when the password gate is enabled.
- Password-free public access when explicitly configured.
- Same-origin request protection and no-store response headers.
- JWT-based application authentication.
- User-scoped journey authorization.
- Fictional demonstration accounts.
- Simulated OTP verification.
- Restrictions on GPS collection and PNR entry.
- API-key protection for cloud ML predictions.
- Local database endpoint configuration.
- Environment-based secret management.

### Public Demonstration Access

The temporary hackathon demonstration allows visitors to
open the RailAware login page without a separate website
access password.

The public access option bypasses only the outer password
gate. The demo runtime guard, fictional-account restrictions,
JWT authentication, journey authorization, cross-site request
protection and privacy restrictions remain enabled.

For an existing correctly configured protected demo runtime:

```dotenv
DEMO_ACCESS_ENABLED=true
DEMO_PUBLIC_ACCESS=true
```

The public access option defaults to disabled when
`DEMO_PUBLIC_ACCESS` is absent or false. Existing strong
password and secret configuration requirements remain in
place, allowing password-protected access to be restored.

These two settings alone are not a complete demo runtime
configuration. All existing runtime guard requirements must
also be satisfied.

Simulated OTP is not genuine identity verification.
Visitors who know a fictional account number may be able
to access that demonstration account. Do not enter real
passenger information or use this prototype for sensitive
journeys.

The temporary public tunnel depends on the development
machine and its local services remaining online.

The demo authentication mechanism is intended for
controlled demonstrations, not real passenger identity
verification.

Do not enter real passenger names, phone numbers,
PNRs, location data or other sensitive information.

No comprehensive independent security audit has been
performed.

## Limitations

RailAware is a historical-data-driven research prototype.

Important limitations include:

1. Historical observations are limited to September 2024
   service dates.
2. The supplementary timetable originates from 2017.
3. Winter fog performance has not been independently
   evaluated.
4. Weather and visibility are not model inputs.
5. No verified live railway feed is connected to the
   current demonstration.
6. Connection labels represent timing-based transfer
   infeasibility proxies, not actual passenger outcomes.
7. The historical model assumes a fixed 10-minute
   transfer requirement and a 24-hour prediction cutoff.
8. Historical publication timestamps are unavailable.
9. Retrospective filtering and correlated connection
   pairs limit evaluation interpretation.
10. The classifier misses more than half of positive
    test cases at its selected threshold.
11. Unseen categories exhibit substantial risk
    underestimation.
12. Arrival quantile intervals are not guaranteed
    confidence bounds.
13. Monitoring-time risk assessment and alternative
    ranking are rule-based.
14. Alternative train operation and seat availability
    are not verified.
15. External notifications are simulated.
16. Full managed AWS deployment remains unverified.
17. The temporary full-stack public tunnel depends on
    the development machine remaining online.
18. Dataset redistribution permissions require
    confirmation.

RailAware does not guarantee successful connections,
ticket availability or safe travel decisions.

Always consult official railway services before acting
on a recommendation.

## Future Roadmap

- Integrate authenticated live railway running data.
- Add current operating-day and timetable validation.
- Incorporate weather and visibility observations.
- Evaluate performance specifically during winter fog.
- Expand historical training and evaluation periods.
- Improve unseen-category handling and risk calibration.
- Support verified preceding-station observations.
- Integrate current seat and service availability.
- Deploy and validate the managed AWS architecture.
- Establish automated database provisioning.
- Conduct load testing and independent security review.
- Validate predictions against actual passenger outcomes.

## Documentation

| Document | Description |
|---|---|
| [System Architecture](docs/architecture/ARCHITECTURE.md) | Original architecture and service responsibilities |
| [DynamoDB Design](docs/architecture/DYNAMODB_DESIGN.md) | Entity keys, indexes and access patterns |
| [API Reference](docs/api/API_REFERENCE.md) | Backend API documentation |
| [ML Model Report](ml-service/MODEL_REPORT.md) | Training, evaluation and research limitations |
| [ML Backend Handover](ml-service/BACKEND_HANDOVER.md) | ML integration contract and runtime details |
| [ML Service README](ml-service/README.md) | ML component documentation |
| [Artifact Availability](ml-service/ARTIFACT_AVAILABILITY.md) | Model and data artifact information |
| [AWS SAM Template](infrastructure/template.yaml) | Proposed AWS infrastructure |

Some component documents describe earlier development
or handover stages under the original FOG MODE name.

This root README summarizes the integrated prototype's
current implementation and deployment status.

## Acknowledgements

RailAware builds on the collaborative FOG MODE hackathon
project.

Contributions and development history are preserved in
the repository's Git commit history.

We acknowledge:

- The original FOG MODE project contributors.
- The RSTGCN railway research project and its authors.
- The maintainers of LightGBM, scikit-learn, FastAPI,
  React, Express and the supporting open-source tools.
- AWS developer tooling and DynamoDB Local.

Third-party datasets and software remain subject to
their respective ownership and licence terms.

No affiliation with or endorsement by Indian Railways,
IRCTC or AWS is implied.

---

<div align="center">

## RailAware

**Anticipate Risks. Travel Smarter.**

*From tracking individual trains to understanding
the complete passenger journey.*

Built as a collaborative railway intelligence
hackathon prototype.

</div>

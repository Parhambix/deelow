# Deelow

Deelow is a real-world event dating platform.

Unlike swipe-based dating applications, Deelow is designed for people who have already met each other during a physical event. After the event, participants can privately express interest by sending a Like or using a single Priority Star. Matches are revealed only when mutual interest exists.

---

# Tech Stack

* Python 3
* Flask
* SQLite
* HTML5
* CSS3
* Vanilla JavaScript
* Jinja2

---

# Current Features

## User

* Secure login
* View participants
* View participant profile
* Like users
* Give a Priority Star
* Automatic Like when a Star is given
* Automatic Star removal when Like is removed
* Golden highlight for starred profiles
* Bottom-sheet profile modal

## Admin

* Dashboard
* User management
* Event management
* Statistics
* Match overview

---

# Matching Rules

### Normal Match

User A likes User B

AND

User B likes User A

---

### Priority Match

One user gives a Star

AND

The other user likes them

---

### Super Match

Both users give each other a Star

---

# Database

Main tables:

* users
* interactions
* matches
* events
* settings

The current MVP assumes a single active event. All non-admin users belong to Event 1.

---

# Project Structure

```text
deelow/
│
├── app.py
├── auth_helpers.py
├── config.py
├── db.py
│
├── routes/
│   ├── admin.py
│   ├── auth.py
│   ├── interactions.py
│   ├── main.py
│   └── matches.py
│
├── services/
│
├── templates/
│
├── static/
│   ├── css/
│   ├── js/
│   └── uploads/
│
└── deelow.db
```

---

# Running the Project

Create a virtual environment:

```bash
python -m venv env
```

Activate it (Windows):

```bash
env\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Run the application:

```bash
python app.py
```

Open:

```text
http://127.0.0.1:5000
```

---

# Development Guidelines

* Keep business logic outside route handlers whenever possible.
* Prefer reusable components over duplicated code.
* Keep JavaScript modular.
* Use SQLite during MVP development.
* Avoid introducing unnecessary dependencies.
* Preserve backward compatibility unless explicitly agreed.

---

# Roadmap

* Profile improvements
* Match engine refinement
* Enhanced Admin dashboard
* Better UI animations
* Notifications
* Multi-event support
* Production deployment

---

# License

Private project.

Copyright © Deelow.

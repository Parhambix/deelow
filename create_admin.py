import sqlite3

conn = sqlite3.connect("deelow.db")

conn.execute("""
INSERT INTO users (
    full_name,
    phone,
    gender,
    is_admin
)
VALUES (?, ?, ?, ?)
""", (
    "Parham",
    "1234",
    "male",
    1
))

conn.commit()
conn.close()

print("Admin created")
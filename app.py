import os
from flask import Flask
 
 
def create_app() -> Flask:
    app = Flask(__name__)
 
    # ── Security ──────────────────────────────────────────────────
    app.secret_key = os.environ.get("SECRET_KEY", "dev-key-replace-before-deploy")
 
    # ── File uploads ──────────────────────────────────────────────
    app.config["UPLOAD_FOLDER"]      = os.path.join("static", "uploads")
    app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024   # 16 MB
 
    # ── Blueprints ────────────────────────────────────────────────
    from routes.auth         import auth_bp
    from routes.main         import main_bp
    from routes.interactions import interactions_bp
    from routes.matches      import matches_bp
    from routes.admin        import admin_bp
 
    app.register_blueprint(auth_bp)
    app.register_blueprint(main_bp)
    app.register_blueprint(interactions_bp)
    app.register_blueprint(matches_bp)
    app.register_blueprint(admin_bp)
 
    return app
 
 
app = create_app()
 
if __name__ == "__main__":
    app.run(debug=True)
 

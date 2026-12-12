import os

# Test bazasi va sozlamalar — app import qilinishidan OLDIN.
os.environ["DATABASE_URL"] = "sqlite:///./test_roundup.db"
os.environ["ADMIN_PASSWORD"] = "admin-pass-1"
os.environ["ALLOW_SELF_REGISTER"] = "1"

-- Roles used by the app. Change the passwords (or inject them) before any real deployment.
-- أدوار قاعدة البيانات: غيّر كلمات المرور قبل أي نشر فعلي.
CREATE ROLE autocomply_owner LOGIN BYPASSRLS PASSWORD 'owner_dev_pw';
CREATE ROLE autocomply_app LOGIN PASSWORD 'app_dev_pw';
CREATE DATABASE autocomply OWNER autocomply_owner;

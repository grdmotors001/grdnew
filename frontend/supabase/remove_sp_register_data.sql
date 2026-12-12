-- OPTIONAL: GRD Supabase me galat import hua SP Register data saaf karne ke liye.
-- Ye sirf import wali tables ko khali karta hai. Live Old Rickshaw Inventory / Vouchers / Sales ko nahi chhedta.
-- Pehle backup le lena. Chalane se pehle SELECT se count dekh lo.
-- SELECT (SELECT count(*) FROM sp_register) sp_rows, (SELECT count(*) FROM sp_register_import) import_rows;
TRUNCATE TABLE sp_register;
TRUNCATE TABLE sp_register_import;
-- repo_register (REPO sheet) agar GRD me bhi galat import hua ho to hi ye line chalao:
-- TRUNCATE TABLE repo_register;

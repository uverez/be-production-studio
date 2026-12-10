# be-Production-studio

כלי פנימי לניהול הפקת סרטים (AI והיברידיים), מהתסריט ועד המוצר הסופי.
אפליקציית web בעברית שאפשר להתקין על המחשב (Chrome / Edge). היא קוראת וכותבת ישירות לתיקיית ההפקה במחשב,
כך שקבצים כבדים לא עולים לשום שרת.

## Sections
סקירה · תסריט · שוטינג · לוקיישנים · דמויות · רפרנסים · סטוריבורד · יצור שוטים (תמונות) · יצור וידאו

## מבנה תיקיית הפקה
```
<הפקה>/
  project.json  project.bak.json
  01_script/ 02_budget/ 03_shotlist/ 04_locations/ 05_characters/ 06_references/
  07_storyboard/<shot>/{selected,drafts}/
  08_production/<shot>/{stills,video}/{selected,drafts}/
  09_edit/ 10_final/
```

## שמות קבצים
- ג'ינרוט AI (תמונה, וידאו, איור סטוריבורד): `0001_S01_SH01_TK01` — מונה כללי משותף, סצנה, שוט, טייק.
- חומר של המשתמש: לא נספר במונה ובעלות. שם זמני `UP_S01_SH01_01` (כלל סופי ייקבע).

## הרצה מקומית
```
python3 -m http.server 8000
```
ואז לפתוח `http://localhost:8000`. פרויקט דמו: `http://localhost:8000/?demo`.

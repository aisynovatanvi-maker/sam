# SAM — Real Image Metadata Extraction Test Harness Report

## 1. Exact folder created
`tests/metadata_extraction/samples/`

## 2. Exact files created
- `tests/metadata_extraction/samples/README.md` — instructions for placing test images.
- `tests/metadata_extraction/samples/.gitkeep` — keeps folder in git.
- `tests/metadata_extraction/.gitignore` — prevents committing personal photos.
- `tests/metadata_extraction/results/.gitkeep` — keeps results folder.
- `tests/metadata_extraction/run_metadata_test.ts` — the test runner.

## 3. Existing extraction function/service reused
- `extractImageMetadata()` from `apps/api/src/checkin/checkin.service.ts`.
- The runner imports and calls this function directly. No duplication.

## 4. Supported image formats
- JPEG (.jpg, .jpeg)
- PNG (.png)
- WebP (.webp)

## 5. Automated tests
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors (API + web).
- Build: success.
- Dry run with empty samples folder: completed successfully.

## 6. Database writes avoided
- The runner only reads files and calls `extractImageMetadata()`.
- No database connections, no inspection records, no evidence records created.

## 7. Exact command to run extraction after adding images
```
npx tsx "C:\xampp\htdocs\Site audit management\tests\metadata_extraction\run_metadata_test.ts"
```

Place images in `tests/metadata_extraction/samples/` first, then run the command.

## 8. Location of generated reports
- `tests/metadata_extraction/results/metadata_extraction_results.json`
- `tests/metadata_extraction/results/metadata_extraction_results.csv`
- `tests/metadata_extraction/results/METADATA_TEST_REPORT.md`

## Photograph metadata progress: 85% (unchanged)
- Real image testing pending (samples folder empty).

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306

use crate::schema::Page;
use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
};

// A slot per path bounds growth across edits. Hash the bytes on every run so
// replaced files, restored mtimes and concurrent writers cannot hide changes.
pub struct Cache {
    dir: PathBuf,
}

impl Cache {
    pub fn open() -> Option<Self> {
        let dir = env::var_os("ADETX_LINT_CACHE_DIR")
            .map(PathBuf::from)
            .or_else(|| dirs::cache_dir().map(|dir| dir.join("adetx-lint")))?;
        fs::create_dir_all(&dir).ok()?;
        Some(Self { dir })
    }

    pub fn entry(&self, file: &Path, bytes: &[u8]) -> Option<Entry> {
        let path = std::path::absolute(file).ok()?;
        let slot = blake3::hash(path.as_os_str().as_encoded_bytes()).to_hex();
        Some(Entry {
            path: self.dir.join(slot.as_str()),
            fingerprint: blake3::keyed_hash(
                include_bytes!(concat!(env!("OUT_DIR"), "/cache-key")),
                bytes,
            ),
        })
    }
}

pub struct Entry {
    path: PathBuf,
    fingerprint: blake3::Hash,
}

impl Entry {
    pub fn read(&self) -> Option<Page> {
        let bytes = fs::read(&self.path).ok()?;
        let payload = bytes.strip_prefix(self.fingerprint.as_bytes().as_slice())?;
        serde_json::from_slice(payload).ok()
    }

    pub fn store(&self, page: &Page) -> std::io::Result<()> {
        // Cache failures never change a lint result. Publish a complete entry
        // with a single rename, including when two processes lint the same file.
        let mut temp = tempfile::NamedTempFile::new_in(self.path.parent().unwrap())?;
        let mut writer = std::io::BufWriter::new(temp.as_file_mut());
        writer.write_all(self.fingerprint.as_bytes())?;
        serde_json::to_writer(&mut writer, page)?;
        writer.flush()?;
        drop(writer);
        temp.persist(&self.path)?;
        Ok(())
    }
}

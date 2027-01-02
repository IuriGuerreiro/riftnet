use rustix::fs::statvfs;

// WARN: read inside the container. A container's root and its Docker volumes share the host disk, so this also covers MinIO and the databases.
pub fn free_bytes() -> anyhow::Result<i64> {
    let disk = statvfs("/")?;
    Ok(i64::try_from(disk.f_bavail.saturating_mul(disk.f_frsize)).unwrap_or(i64::MAX))
}

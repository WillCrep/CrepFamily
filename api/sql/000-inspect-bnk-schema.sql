SET NOCOUNT ON;

SELECT
    t.name AS TableName,
    c.name AS ColumnName,
    TYPE_NAME(c.user_type_id) AS DataType,
    c.max_length AS MaxLengthBytes,
    c.is_nullable AS IsNullable,
    c.is_identity AS IsIdentity,
    c.is_computed AS IsComputed
FROM sys.tables AS t
INNER JOIN sys.columns AS c ON c.object_id = t.object_id
WHERE t.name IN (
    N'BnkUsers',
    N'BnkUserTokens',
    N'BnkHouseholds',
    N'BnkHouseholdMembers',
    N'BnkCategories',
    N'BnkBudgets'
)
ORDER BY t.name, c.column_id;

SELECT
    t.name AS TableName,
    i.name AS IndexName,
    i.is_primary_key AS IsPrimaryKey,
    i.is_unique AS IsUnique,
    c.name AS KeyColumn,
    ic.key_ordinal AS KeyOrdinal
FROM sys.tables AS t
INNER JOIN sys.indexes AS i ON i.object_id = t.object_id
INNER JOIN sys.index_columns AS ic
    ON ic.object_id = i.object_id
    AND ic.index_id = i.index_id
INNER JOIN sys.columns AS c
    ON c.object_id = ic.object_id
    AND c.column_id = ic.column_id
WHERE t.name IN (
    N'BnkUsers',
    N'BnkUserTokens',
    N'BnkHouseholds',
    N'BnkHouseholdMembers',
    N'BnkCategories',
    N'BnkBudgets'
)
  AND i.index_id > 0
  AND i.is_hypothetical = 0
  AND ic.key_ordinal > 0
ORDER BY t.name, i.name, ic.key_ordinal;

SELECT
    Role,
    COUNT_BIG(*) AS MemberCount
FROM dbo.BnkHouseholdMembers
GROUP BY Role
ORDER BY Role;

SELECT
    COUNT_BIG(*) AS DuplicateNormalizedEmailGroups
FROM (
    SELECT LOWER(LTRIM(RTRIM(Email))) AS NormalizedEmail
    FROM dbo.BnkUsers
    GROUP BY LOWER(LTRIM(RTRIM(Email)))
    HAVING COUNT_BIG(*) > 1
) AS duplicates;

SELECT
    CASE
        WHEN PasswordHash LIKE N'$2a$%'
          OR PasswordHash LIKE N'$2b$%'
          OR PasswordHash LIKE N'$2y$%' THEN N'bcrypt'
        WHEN PasswordHash LIKE N'$argon2%' THEN N'argon2'
        WHEN PasswordHash LIKE N'AQAAAA%' THEN N'ASP.NET Identity'
        WHEN PasswordHash LIKE N'pbkdf2_sha256$%' THEN N'Django PBKDF2'
        WHEN PasswordHash LIKE N'$scrypt$%'
          OR PasswordHash LIKE N'scrypt$%' THEN N'scrypt'
        ELSE N'other-or-unknown'
    END AS PasswordHashFormat,
    COUNT_BIG(*) AS UserCount
FROM dbo.BnkUsers
GROUP BY CASE
    WHEN PasswordHash LIKE N'$2a$%'
      OR PasswordHash LIKE N'$2b$%'
      OR PasswordHash LIKE N'$2y$%' THEN N'bcrypt'
    WHEN PasswordHash LIKE N'$argon2%' THEN N'argon2'
    WHEN PasswordHash LIKE N'AQAAAA%' THEN N'ASP.NET Identity'
    WHEN PasswordHash LIKE N'pbkdf2_sha256$%' THEN N'Django PBKDF2'
    WHEN PasswordHash LIKE N'$scrypt$%'
      OR PasswordHash LIKE N'scrypt$%' THEN N'scrypt'
    ELSE N'other-or-unknown'
END
ORDER BY PasswordHashFormat;

SELECT
    COUNT_BIG(*) AS TokenRowCount,
    SUM(CASE WHEN IsRevoked = 0 AND ExpiresAt > SYSUTCDATETIME() THEN 1 ELSE 0 END)
        AS ActiveTokenRowCount,
    COUNT(DISTINCT UserId) AS UsersWithTokenRows,
    MAX(LEN(Token)) AS MaxTokenLength
FROM dbo.BnkUserTokens;

SELECT
    LEN(PasswordHash) AS ValueLength,
    CASE
        WHEN LEN(PasswordHash) = 64
          AND PasswordHash NOT LIKE N'%[^0-9A-Fa-f]%' THEN N'hex-64'
        WHEN PasswordHash NOT LIKE N'%[^A-Za-z0-9+/=]%' THEN N'base64-like'
        ELSE N'other'
    END AS Representation,
    COUNT_BIG(*) AS UserCount
FROM dbo.BnkUsers
GROUP BY LEN(PasswordHash), CASE
    WHEN LEN(PasswordHash) = 64
      AND PasswordHash NOT LIKE N'%[^0-9A-Fa-f]%' THEN N'hex-64'
    WHEN PasswordHash NOT LIKE N'%[^A-Za-z0-9+/=]%' THEN N'base64-like'
    ELSE N'other'
END
ORDER BY ValueLength, Representation;

SELECT
    LEN(Token) AS ValueLength,
    CASE
        WHEN LEN(Token) = 64
          AND Token NOT LIKE N'%[^0-9A-Fa-f]%' THEN N'hex-64'
        WHEN Token NOT LIKE N'%[^A-Za-z0-9_-]%' THEN N'base64url-like'
        ELSE N'other'
    END AS Representation,
    COUNT_BIG(*) AS TokenCount
FROM dbo.BnkUserTokens
GROUP BY LEN(Token), CASE
    WHEN LEN(Token) = 64
      AND Token NOT LIKE N'%[^0-9A-Fa-f]%' THEN N'hex-64'
    WHEN Token NOT LIKE N'%[^A-Za-z0-9_-]%' THEN N'base64url-like'
    ELSE N'other'
END
ORDER BY ValueLength, Representation;

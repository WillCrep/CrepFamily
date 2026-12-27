SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF COL_LENGTH(N'dbo.BnkUserTokens', N'TokenFamilyId') IS NULL
    BEGIN
        ALTER TABLE dbo.BnkUserTokens
            ADD TokenFamilyId UNIQUEIDENTIFIER NULL;
    END;

    CREATE TABLE #LegacyTokens (UserTokenId INT PRIMARY KEY);

    EXEC sys.sp_executesql N'
        INSERT INTO #LegacyTokens (UserTokenId)
        SELECT UserTokenId
        FROM dbo.BnkUserTokens
        WHERE TokenFamilyId IS NULL;';

    EXEC sys.sp_executesql N'
        UPDATE dbo.BnkUserTokens
        SET TokenFamilyId = NEWID()
        WHERE TokenFamilyId IS NULL;';

    UPDATE tokens
    SET IsRevoked = 1
    FROM dbo.BnkUserTokens AS tokens
    INNER JOIN #LegacyTokens AS legacy
        ON legacy.UserTokenId = tokens.UserTokenId
    WHERE tokens.IsRevoked = 0;

    IF EXISTS (
        SELECT 1
        FROM sys.columns
        WHERE object_id = OBJECT_ID(N'dbo.BnkUserTokens')
          AND name = N'TokenFamilyId'
          AND is_nullable = 1
    )
    BEGIN
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.BnkUserTokens
                ALTER COLUMN TokenFamilyId UNIQUEIDENTIFIER NOT NULL;';
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.BnkUserTokens')
          AND name = N'IX_BnkUserTokens_TokenFamilyId'
    )
    BEGIN
        EXEC sys.sp_executesql N'
            CREATE INDEX IX_BnkUserTokens_TokenFamilyId
                ON dbo.BnkUserTokens (TokenFamilyId, IsRevoked);';
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;

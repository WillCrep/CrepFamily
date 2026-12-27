SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    DECLARE @InviteCodeIndexes TABLE (
        IndexName SYSNAME PRIMARY KEY,
        IsUniqueConstraint BIT NOT NULL
    );
    DECLARE @InviteCodeIndex SYSNAME;
    DECLARE @IsUniqueConstraint BIT;
    DECLARE @DropStatement NVARCHAR(MAX);

    INSERT INTO @InviteCodeIndexes (IndexName, IsUniqueConstraint)
        SELECT i.name, i.is_unique_constraint
        FROM sys.indexes AS i
        INNER JOIN sys.index_columns AS ic
            ON ic.object_id = i.object_id
            AND ic.index_id = i.index_id
        INNER JOIN sys.columns AS c
            ON c.object_id = ic.object_id
            AND c.column_id = ic.column_id
        WHERE i.object_id = OBJECT_ID(N'dbo.BnkHouseholds')
          AND i.is_unique = 1
          AND i.has_filter = 0
          AND ic.key_ordinal > 0
          AND c.name = N'InviteCode';

    WHILE EXISTS (SELECT 1 FROM @InviteCodeIndexes)
    BEGIN
        SELECT TOP (1)
            @InviteCodeIndex = IndexName,
            @IsUniqueConstraint = IsUniqueConstraint
        FROM @InviteCodeIndexes
        ORDER BY IndexName;

        DELETE FROM @InviteCodeIndexes
        WHERE IndexName = @InviteCodeIndex;

        IF @IsUniqueConstraint = 1
        BEGIN
            SET @DropStatement = N'ALTER TABLE dbo.BnkHouseholds DROP CONSTRAINT '
                + QUOTENAME(@InviteCodeIndex) + N';';
        END
        ELSE
        BEGIN
            SET @DropStatement = N'DROP INDEX '
                + QUOTENAME(@InviteCodeIndex)
                + N' ON dbo.BnkHouseholds;';
        END;

        EXEC sys.sp_executesql @DropStatement;
    END;

    ALTER TABLE dbo.BnkHouseholds
        ALTER COLUMN InviteCode VARCHAR(10) NULL;

    UPDATE dbo.BnkHouseholds
    SET InviteCode = NULL
    WHERE InviteCode IS NOT NULL;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.BnkHouseholds')
          AND name = N'UX_BnkHouseholds_InviteCode_NonNull'
    )
    BEGIN
        CREATE UNIQUE INDEX UX_BnkHouseholds_InviteCode_NonNull
            ON dbo.BnkHouseholds (InviteCode)
            WHERE InviteCode IS NOT NULL;
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;

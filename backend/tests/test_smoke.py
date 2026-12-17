import repair


def test_package_imports_and_has_version():
    assert isinstance(repair.__version__, str)
    assert repair.__version__
